"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bot, Send, Sparkles, User } from "lucide-react";
import { api } from "@/lib/client";
import { formatInr } from "@/lib/money";
import { Badge, Button, Card, Dialog, inputCls, cn } from "@/components/ui";
import { StatusBadge } from "@/components/trading/bits";
import { useToast } from "@/components/ui/toast";
import { useShell } from "@/components/layout/app-shell";
import type { AiProposal, ApprovalRequest, TradeOrder } from "@/types";

interface Msg { role: "user" | "assistant"; text: string; proposal?: AiProposal; mode?: string; via?: string; notice?: string }
interface AiReply { reply: string; proposal?: AiProposal; mode: string; via?: string; notice?: string; disclaimer: string }

const SUGGESTED = ["Analyse RELIANCE stock.", "Which stocks are performing well?", "Analyse my portfolio.", "Is my portfolio too concentrated?", "Suggest a hypothetical trade.", "Explain the risks of TCS."];

export default function AiPage() {
  const toast = useToast();
  const { reload } = useShell();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<AiProposal | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<Record<string, string>>({});
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, busy]);

  async function ask(text: string) {
    const t = text.trim();
    if (!t || busy) return;
    const history = msgs.map((m) => ({ role: m.role, text: m.text }));
    setMsgs((m) => [...m, { role: "user", text: t }]);
    setInput("");
    setBusy(true);
    try {
      const r = await api<AiReply>("/api/ai", { method: "POST", body: { message: t, history } });
      setMsgs((m) => [...m, { role: "assistant", text: r.reply, proposal: r.proposal, mode: r.mode, via: r.via, notice: r.notice }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "assistant", text: `Sorry, I could not answer: ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  }

  async function submitTrade() {
    if (!review) return;
    setSubmitting(true);
    try {
      const r = await api<{ order: TradeOrder; approval?: ApprovalRequest }>("/api/trades", { method: "POST", body: { proposalId: review.id } });
      setDone((d) => ({ ...d, [review.id]: r.order.status }));
      toast(r.order.status === "PENDING_APPROVAL" ? "Submitted. The risk engine requires human approval via M91; nothing executes until a human answers." : `Order ${r.order.status}.`, r.order.status === "EXECUTED" ? "ok" : "info");
      await reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setSubmitting(false);
      setReview(null);
    }
  }

  const mode = msgs.findLast((m) => m.mode)?.mode;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">AI Assistant</h1>
        {mode && <Badge tone={mode === "gemini" ? "up" : "accent"}>{mode === "gemini" ? "Gemini connected" : "Built-in assistant (deterministic)"}</Badge>}
      </div>
      <p className="rounded-lg border border-warn/30 bg-warn/10 p-2 text-xs text-warn">Educational use only. AI suggestions are simulated and are not financial advice. The assistant can never execute, approve or override anything: every trade goes through the risk engine and, when required, a human via M91.</p>

      <Card className="flex min-h-[26rem] flex-col">
        <div className="flex-1 space-y-4 overflow-y-auto pr-1">
          {msgs.length === 0 && (
            <div className="py-6 text-center">
              <Sparkles className="mx-auto mb-2 h-8 w-8 text-accent" />
              <p className="font-medium">Ask about stocks or your portfolio</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">{SUGGESTED.map((s) => <Button key={s} size="sm" onClick={() => void ask(s)}>{s}</Button>)}</div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={cn("flex gap-3", m.role === "user" && "flex-row-reverse")}>
              <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full", m.role === "user" ? "bg-accent/20" : "bg-panel2")}>{m.role === "user" ? <User className="h-4 w-4" /> : <Bot className="h-4 w-4" />}</div>
              <div className={cn("max-w-[85%] space-y-2 rounded-xl px-3 py-2 text-sm", m.role === "user" ? "bg-accent/15" : "bg-panel2")}>
                <p className="whitespace-pre-wrap">{m.text}</p>
                {m.notice && <p className="text-xs text-warn">{m.notice}</p>}
                {m.role === "assistant" && m.via && <p className="text-[10px] text-muted">{m.via === "gemini" ? "Answered by Gemini (uses quota)" : m.via === "cache" ? "Cached Gemini answer (no quota used)" : "Answered from your app data (no quota used)"}</p>}
                {m.proposal && (
                  <div className="rounded-lg border border-line bg-bg p-3">
                    <div className="mb-1 flex items-center justify-between"><b>Hypothetical trade proposal</b><StatusBadge s={m.proposal.riskLevel} /></div>
                    <p><b className={m.proposal.action === "BUY" ? "text-up" : "text-down"}>{m.proposal.action}</b> {m.proposal.quantity} × {m.proposal.symbol} @ {formatInr(m.proposal.price)} ≈ <b>{formatInr(m.proposal.estimatedValue)}</b></p>
                    <p className="mt-1 text-xs text-muted">{m.proposal.explanation}</p>
                    <p className="mt-1 text-[11px] text-muted">The risk level shown is the AI&apos;s opinion; the deterministic risk engine decides.</p>
                    {done[m.proposal.id] ? <p className="mt-2 text-xs">Submitted: <StatusBadge s={done[m.proposal.id]} /> <Link href="/approvals" className="ml-1 text-accent underline">View approvals</Link></p> : <Button className="mt-2" size="sm" variant="primary" onClick={() => setReview(m.proposal!)}>Review Trade</Button>}
                  </div>
                )}
              </div>
            </div>
          ))}
          {busy && <p className="text-sm text-muted">Thinking…</p>}
          <div ref={end} />
        </div>
        <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={1000} placeholder="Ask about a stock or your portfolio…" className={inputCls} aria-label="Message" />
          <Button variant="primary" type="submit" busy={busy} disabled={!input.trim()}><Send className="h-4 w-4" /> Send</Button>
        </form>
      </Card>

      <Dialog open={!!review} onClose={() => !submitting && setReview(null)} title="Submit AI proposal for review"
        footer={<><Button onClick={() => setReview(null)} disabled={submitting}>Cancel</Button><Button variant="primary" busy={submitting} onClick={submitTrade}>Submit to risk engine</Button></>}>
        {review && <p>{review.action} {review.quantity} × {review.symbol} (≈ {formatInr(review.estimatedValue)}). The risk engine will evaluate it with current simulated prices. If it exceeds limits, it waits for a human to approve in M91 before anything executes.</p>}
      </Dialog>
    </div>
  );
}
