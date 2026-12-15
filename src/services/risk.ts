/** Deterministic, explainable risk rules. AI output is never the final authority. */
import { formatInr } from "@/lib/money";
import type { OrderSource, Paise, RiskLevel, RuleCode, Settings, TradeType } from "@/types";

export interface TradeRiskInput {
  type: TradeType;
  symbol: string;
  quantity: number;
  price: Paise;
  source: OrderSource;
  /** Risk level self-reported by the AI. Can only make the outcome stricter, never looser. */
  aiRiskLevel?: RiskLevel;
  tradingPaused: boolean;
  cash: Paise;
  heldQuantity: number;
  /** Value of the current position in this stock (paise) */
  heldValue: Paise;
  portfolioValue: Paise;
  stale: boolean;
  settings: Settings;
  /** Rule exceptions already granted by a valid human approval. */
  grantedExceptions?: RuleCode[];
}

export interface TradeRiskResult {
  level: RiskLevel;
  reasons: string[];
  /** Rules that require human approval and have not been granted yet. */
  approvalCodes: RuleCode[];
  /** Hard block that no approval can bypass. */
  blocked?: { code: string; message: string };
}

const ORDER: RiskLevel[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
const maxLevel = (a: RiskLevel, b: RiskLevel) => (ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b);

export function evaluateTrade(i: TradeRiskInput): TradeRiskResult {
  const value = i.price * i.quantity;
  const reasons: string[] = [];
  const approvalCodes: RuleCode[] = [];
  const granted = new Set(i.grantedExceptions ?? []);
  let level: RiskLevel = "LOW";
  let blocked: TradeRiskResult["blocked"];

  // Hard safety rules (never bypassed by approval)
  if (i.tradingPaused) blocked = { code: "TRADING_PAUSED", message: "New trading is paused until a human reviews the portfolio." };
  else if (i.stale) blocked = { code: "MARKET_DATA_UNAVAILABLE", message: "Market data is unavailable or stale." };
  else if (i.type === "BUY" && value > i.cash) blocked = { code: "INSUFFICIENT_FUNDS", message: `Insufficient virtual balance: need ${formatInr(value)}, have ${formatInr(i.cash)}.` };
  else if (i.type === "SELL" && i.quantity > i.heldQuantity) blocked = { code: "INSUFFICIENT_HOLDINGS", message: `Cannot sell ${i.quantity} shares of ${i.symbol}; you hold ${i.heldQuantity}.` };
  if (blocked) return { level: "HIGH", reasons: [blocked.message], approvalCodes: [], blocked };

  if (value >= i.settings.highValueThreshold * 0.5) level = "MEDIUM";

  let triggered = 0;
  // Rule 1: high-value trade. A manual order-panel trade executes immediately unless the owner turned approval on.
  if (value > i.settings.highValueThreshold) {
    const exempt = i.source === "MANUAL" && !i.settings.manualApproval;
    reasons.push(
      `Trade value ${formatInr(value)} exceeds the high-value threshold of ${formatInr(i.settings.highValueThreshold)}${exempt ? " (manual order: executes immediately, no approval needed)" : ""}.`,
    );
    if (!exempt) {
      triggered++;
      if (!granted.has("HIGH_VALUE")) approvalCodes.push("HIGH_VALUE");
    }
    level = maxLevel(level, "HIGH");
  }

  // Rule 2: AI-generated trade beyond configured limits
  if (i.source === "AI") {
    const aiHigh = i.aiRiskLevel === "HIGH" || i.aiRiskLevel === "CRITICAL";
    if (value > i.settings.aiTradeThreshold || aiHigh) {
      triggered++;
      reasons.push(
        aiHigh
          ? `AI-generated proposal is self-rated ${i.aiRiskLevel} risk; human approval required.`
          : `AI-generated trade value ${formatInr(value)} exceeds the AI trade limit of ${formatInr(i.settings.aiTradeThreshold)}.`,
      );
      if (!granted.has("AI_TRADE")) approvalCodes.push("AI_TRADE");
      level = maxLevel(level, "HIGH");
    }
  }

  // Rule 5: concentration (buys only)
  if (i.type === "BUY" && i.portfolioValue > 0) {
    const pct = ((i.heldValue + value) / i.portfolioValue) * 100;
    if (pct > i.settings.concentrationPct) {
      const exempt = i.source === "MANUAL" && !i.settings.manualApproval;
      reasons.push(`Purchase would put ${pct.toFixed(1)}% of the portfolio in ${i.symbol} (limit ${i.settings.concentrationPct}%)${exempt ? " (manual order: executes immediately, warning only)" : ""}.`);
      if (!exempt) {
        triggered++;
        if (!granted.has("CONCENTRATION")) approvalCodes.push("CONCENTRATION");
      }
      level = maxLevel(level, "HIGH");
    }
  }

  if (triggered >= 2 || (triggered >= 1 && value >= i.settings.highValueThreshold * 5)) level = "CRITICAL";
  if (reasons.length === 0) reasons.push("Within all configured risk limits.");
  return { level, reasons, approvalCodes };
}

// ---------- Portfolio monitoring (rules 3, 4, 6) ----------

export interface MonitorInput {
  settings: Settings;
  date: string; // YYYY-MM-DD
  stale: boolean;
  dailyPnl: Paise;
  portfolioValue: Paise;
  holdings: { symbol: string; quantity: number; price: Paise; prevClose: Paise }[];
}

export interface DesiredRiskEvent {
  type: "PORTFOLIO_LOSS" | "PRICE_DROP" | "MARKET_DATA";
  dedupKey: string;
  severity: RiskLevel;
  symbol?: string;
  description: string;
  active: boolean;
}

export function evaluateMonitor(m: MonitorInput): DesiredRiskEvent[] {
  const out: DesiredRiskEvent[] = [];
  out.push({
    type: "MARKET_DATA",
    dedupKey: "MARKET_DATA",
    severity: "HIGH",
    description: "Market data is unavailable or stale. Trade execution is blocked.",
    active: m.stale,
  });
  if (m.stale) return out; // never evaluate price rules on stale data

  const base = m.portfolioValue - m.dailyPnl;
  const lossPct = base > 0 && m.dailyPnl < 0 ? (-m.dailyPnl / base) * 100 : 0;
  out.push({
    type: "PORTFOLIO_LOSS",
    dedupKey: `PORTFOLIO_LOSS:${m.date}`,
    severity: "CRITICAL",
    description: `Daily portfolio loss is ${lossPct.toFixed(2)}% (${formatInr(m.dailyPnl)}), at or above the ${m.settings.dailyLossPct}% threshold.`,
    active: lossPct >= m.settings.dailyLossPct,
  });
  for (const h of m.holdings) {
    const dropPct = ((h.prevClose - h.price) / h.prevClose) * 100;
    out.push({
      type: "PRICE_DROP",
      dedupKey: `PRICE_DROP:${h.symbol}:${m.date}`,
      severity: "HIGH",
      symbol: h.symbol,
      description: `${h.symbol} is down ${dropPct.toFixed(2)}% versus its reference (previous close). Exposure: ${formatInr(h.price * h.quantity)}. No automatic sale will be made.`,
      active: dropPct >= m.settings.priceDropPct,
    });
  }
  return out;
}
