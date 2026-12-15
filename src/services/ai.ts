/**
 * AI assistant. Server-side only. AI output is untrusted: it is parsed, validated, and can only ever produce
 * a *proposal* that a human must submit; the trading + risk engines make every real decision.
 */
import { z } from "zod";
import { appEnv } from "@/config/env";
import { STOCKS, SYMBOLS } from "@/config/stocks";
import { formatInr, formatPct } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { repo } from "@/services/database";
import { getMovers, getQuote, getQuotes } from "@/services/market";
import { computePortfolio } from "@/services/portfolio";
import type { AiProposal, RiskLevel } from "@/types";

export const DISCLAIMER = "Educational use only. AI suggestions are simulated, are not financial advice, and never execute trades.";

const ProposalSchema = z.object({
  symbol: z.string().transform((s) => s.trim().toUpperCase()).refine((s) => SYMBOLS.includes(s), "unknown symbol"),
  action: z.enum(["BUY", "SELL"]),
  quantity: z.number().int().positive().max(100_000),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  explanation: z.string().min(1).max(1500),
});
const ReplySchema = z.object({ reply: z.string().min(1).max(6000), proposal: ProposalSchema.nullish() });

export interface AiResult {
  reply: string;
  proposal?: AiProposal;
  mode: "gemini" | "demo";
  notice?: string;
  disclaimer: string;
}

/** Validate + store an AI proposal. Prices and values come from our market data, never from the model. */
export function acceptProposal(raw: unknown): AiProposal | undefined {
  const parsed = ProposalSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const p = parsed.data;
  const held = repo.holding(p.symbol)?.quantity ?? 0;
  if (p.action === "SELL" && (held === 0 || p.quantity > held)) {
    // Clamp to what is actually held; drop if nothing is held.
    if (held === 0) return undefined;
    p.quantity = held;
  }
  const price = getQuote(p.symbol).price;
  const proposal: AiProposal = {
    id: newId("prop"),
    symbol: p.symbol,
    action: p.action,
    quantity: p.quantity,
    price,
    estimatedValue: price * p.quantity,
    riskLevel: p.riskLevel as RiskLevel,
    explanation: p.explanation,
    createdAt: nowIso(),
  };
  repo.saveProposal(proposal);
  return proposal;
}

function context(): string {
  const p = computePortfolio();
  const q = getQuotes().map((x) => `${x.symbol} ${formatInr(x.price)} (${formatPct(x.changePct)} today)`).join("; ");
  const h = p.holdings.map((x) => `${x.symbol} qty ${x.quantity} avg ${formatInr(x.avgPrice)} now ${formatInr(x.price)} P&L ${formatInr(x.pnl)} alloc ${x.allocationPct.toFixed(1)}%`).join("; ") || "none";
  const s = repo.settings();
  return [
    "All prices are SIMULATED (not live exchange data). Currency INR.",
    `Market: ${q}`,
    `Portfolio: total ${formatInr(p.totalValue)}, cash ${formatInr(p.cash)}, daily P&L ${formatInr(p.dailyPnl)}, trading paused: ${p.tradingPaused}`,
    `Holdings: ${h}`,
    `Risk limits: high-value ${formatInr(s.highValueThreshold)}, concentration ${s.concentrationPct}%`,
  ].join("\n");
}

const SYSTEM = `You are the educational assistant inside TradeGuard AI, a PAPER trading app (virtual money, simulated prices).
Use ONLY the data in the provided context for prices and holdings; never invent numbers. You cannot execute trades, change balances,
approve anything or override risk rules. Answer concisely. If the user asks for a hypothetical trade, include a "proposal"
(symbol from the universe, action BUY/SELL, whole-number quantity, riskLevel LOW|MEDIUM|HIGH|CRITICAL, explanation); otherwise omit it.
Respond with JSON: {"reply": string, "proposal"?: {...}}. Add no financial-advice claims.`;

async function askGemini(message: string, history: { role: "user" | "assistant"; text: string }[]): Promise<AiResult> {
  const env = appEnv();
  const contents = [
    ...history.slice(-6).map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.text.slice(0, 2000) }] })),
    { role: "user", parts: [{ text: `Context:\n${context()}\n\nQuestion: ${message}` }] },
  ];
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25_000);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.geminiModel)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.geminiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents,
        generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
      }),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const j = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    const text = j.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    let obj: unknown;
    try {
      obj = JSON.parse(text);
    } catch {
      return { reply: text.slice(0, 6000) || "No response.", mode: "gemini", disclaimer: DISCLAIMER };
    }
    const parsed = ReplySchema.safeParse(obj);
    if (!parsed.success) return { reply: typeof (obj as { reply?: unknown })?.reply === "string" ? String((obj as { reply: string }).reply).slice(0, 6000) : text.slice(0, 6000), mode: "gemini", disclaimer: DISCLAIMER };
    const proposal = parsed.data.proposal ? acceptProposal(parsed.data.proposal) : undefined;
    const notice = parsed.data.proposal && !proposal ? "The model's trade proposal failed validation and was discarded." : undefined;
    return { reply: parsed.data.reply, proposal, notice, mode: "gemini", disclaimer: DISCLAIMER };
  } finally {
    clearTimeout(t);
  }
}

// ---------------- Deterministic demo assistant ----------------
function findSymbol(text: string): string | undefined {
  const up = text.toUpperCase();
  return STOCKS.find((s) => up.includes(s.symbol) || up.includes(s.name.toUpperCase().split(" ")[0]))?.symbol;
}

function demoAnswer(message: string): AiResult {
  const m = message.toLowerCase();
  const base = { mode: "demo" as const, disclaimer: DISCLAIMER };
  const sym = findSymbol(message);
  const p = computePortfolio();

  if (/hypothetical|suggest|propose|recommend/.test(m) && !/risk/.test(m.replace(/hypothetical/g, ""))) {
    const target = sym ?? getMovers(1).gainers[0].symbol;
    const q = getQuote(target);
    const qty = Math.max(1, Math.floor(7_500_000 / q.price)); // ~INR 75,000: deliberately above the high-value limit
    const proposal = acceptProposal({
      symbol: target,
      action: "BUY",
      quantity: qty,
      riskLevel: "HIGH",
      explanation: `${target} moved ${formatPct(q.changePct)} today on simulated data. This hypothetical buy of about ${formatInr(q.price * qty)} is intentionally above the high-value limit so you can see human approval in action.`,
    });
    return { ...base, reply: `Here is a hypothetical (not advice) idea based on simulated data: BUY ${qty} ${target} at about ${formatInr(q.price)}. Use "Review Trade" to submit it; the risk engine will decide whether a human must approve it.`, proposal };
  }
  if (/concentrat/.test(m) || /portfolio/.test(m)) {
    if (!p.holdings.length) return { ...base, reply: `Your portfolio is entirely cash (${formatInr(p.cash)}), so there is no concentration risk yet. Total value: ${formatInr(p.totalValue)}.` };
    const top = [...p.holdings].sort((a, b) => b.allocationPct - a.allocationPct)[0];
    const lim = repo.settings().concentrationPct;
    return {
      ...base,
      reply: `Portfolio value ${formatInr(p.totalValue)}: cash ${formatInr(p.cash)}, invested ${formatInr(p.invested)}. Overall P&L ${formatInr(p.overallPnl, { sign: true })}, today ${formatInr(p.dailyPnl, { sign: true })}. Largest position: ${top.symbol} at ${top.allocationPct.toFixed(1)}% of the portfolio (limit ${lim}%) — ${top.allocationPct > lim ? "above the limit" : "within the limit"}.`,
    };
  }
  if (/risk/.test(m) && sym) {
    const q = getQuote(sym);
    return { ...base, reply: `${sym} (${q.name}) trades at ${formatInr(q.price)}, ${formatPct(q.changePct)} today. Risks: simulated volatility of roughly 1-2% a day, and a buy above ${formatInr(repo.settings().highValueThreshold)} or above ${repo.settings().concentrationPct}% of your portfolio needs human approval through M91. Prices here are simulated.` };
  }
  if (/perform|gain|well|best|top/.test(m)) {
    const { gainers, losers } = getMovers(3);
    return { ...base, reply: `Top gainers today (simulated): ${gainers.map((g) => `${g.symbol} ${formatPct(g.changePct)}`).join(", ")}. Top losers: ${losers.map((g) => `${g.symbol} ${formatPct(g.changePct)}`).join(", ")}.` };
  }
  if (sym) {
    const q = getQuote(sym);
    const held = repo.holding(sym);
    const c = getQuotes().find((x) => x.symbol === sym)!;
    return { ...base, reply: `${sym} (${q.name}): ${formatInr(q.price)}, ${formatPct(c.changePct)} vs previous close ${formatInr(q.prevClose)}. Day range ${formatInr(q.low)} - ${formatInr(q.high)}. ${held ? `You hold ${held.quantity} shares (avg ${formatInr(Math.round(held.totalCost / held.quantity))}).` : "You do not hold this stock."} All values are simulated.` };
  }
  return { ...base, reply: "I can analyse a stock (e.g. \"Analyse RELIANCE\"), summarise your portfolio, check concentration, name top performers, or suggest a hypothetical trade. Try one of the suggested questions." };
}

export async function askAssistant(message: string, history: { role: "user" | "assistant"; text: string }[] = []): Promise<AiResult> {
  if (!appEnv().geminiKey) return demoAnswer(message);
  try {
    return await askGemini(message, history);
  } catch {
    const d = demoAnswer(message);
    return { ...d, notice: "Gemini was unavailable, so the deterministic demo assistant answered instead." };
  }
}

export const geminiStatus = () => ({ configured: !!appEnv().geminiKey, mode: appEnv().geminiKey ? ("gemini" as const) : ("demo" as const), model: appEnv().geminiModel });
