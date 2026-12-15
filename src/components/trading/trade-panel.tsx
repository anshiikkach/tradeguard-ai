"use client";
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { api, uid, useApi } from "@/lib/client";
import { formatInr, toPaise } from "@/lib/money";
import { Button, Card, CardTitle, Dialog, inputCls } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { useShell } from "@/components/layout/app-shell";
import type { Quote, Settings, TradeOrder, ApprovalRequest, ConditionalOrder } from "@/types";

type OrderKind = "MARKET" | "LIMIT" | "STOP_LOSS" | "TRAILING_STOP" | "BRACKET";
const KIND_LABEL: Record<OrderKind, string> = { MARKET: "Market", LIMIT: "Limit", STOP_LOSS: "Stop-loss", TRAILING_STOP: "Trailing", BRACKET: "Target + SL" };

export function TradePanel({ quote, initialType = "BUY", heldQty, onDone }: { quote: Quote; initialType?: "BUY" | "SELL"; heldQty: number; onDone?: () => void }) {
  const toast = useToast();
  const { data: shell, reload } = useShell();
  const settings = useApi<{ settings: Settings }>("/api/settings").data?.settings;
  const [type, setType] = useState<"BUY" | "SELL">(initialType);
  const [qty, setQty] = useState("1");
  const [kind, setKind] = useState<OrderKind>("MARKET");
  const [trigger, setTrigger] = useState("");
  const [trail, setTrail] = useState("5");
  const [target, setTarget] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(uid());

  const q = Number(qty);
  const valid = Number.isInteger(q) && q > 0;
  const trig = Number(trigger);
  const trigPaise = Number.isFinite(trig) && trig > 0 ? toPaise(trig) : 0;
  const resting = kind !== "MARKET";
  const targetPaise = Number(target) > 0 ? toPaise(Number(target)) : 0;
  const trailPct = Number(trail);
  const unit = (kind === "LIMIT" || kind === "STOP_LOSS") && trigPaise ? trigPaise : quote.price;
  const value = valid ? unit * q : 0;
  const charges = useApi<{ total: number; applied: boolean; brokerage: number; stt: number; gst: number }>(`/api/charges?type=${type}&value=${value}`).data;
  const bracketProblem = kind !== "BRACKET" ? "" : !trigPaise || !targetPaise ? "Enter both a stop-loss and a target price." : trigPaise >= quote.price ? `Stop-loss must be below the current price ${formatInr(quote.price)}.` : targetPaise <= quote.price ? `Target must be above the current price ${formatInr(quote.price)}.` : "";
  const trailProblem = kind !== "TRAILING_STOP" ? "" : !(trailPct >= 0.5 && trailPct <= 50) ? "Trail must be between 0.5% and 50%." : "";
  const triggerProblem = !resting ? "" : kind === "BRACKET" ? bracketProblem : kind === "TRAILING_STOP" ? trailProblem : !trigPaise ? "Enter a trigger price." : kind === "STOP_LOSS" || type === "BUY" ? (trigPaise >= quote.price ? `Trigger must be below the current price ${formatInr(quote.price)}.` : "") : trigPaise <= quote.price ? `A sell limit must be above the current price ${formatInr(quote.price)}.` : "";
  const cash = shell?.portfolio.cash ?? 0;
  const needsApproval = !resting && !!settings && settings.manualApproval && valid && value > settings.highValueThreshold;
  const heldValue = (shell?.portfolio.holdings.find((h) => h.symbol === quote.symbol)?.value ?? 0);
  const concPct = shell && valid && type === "BUY" && shell.portfolio.totalValue ? ((heldValue + value) / shell.portfolio.totalValue) * 100 : 0;
  const concWarn = !!settings && concPct > settings.concentrationPct;
  const problem = !valid ? "Enter a whole number of shares." : triggerProblem ? triggerProblem : type === "BUY" && value > cash ? "Not enough virtual balance." : type === "SELL" && q > heldQty ? `You only hold ${heldQty} shares.` : quote.stale ? "Market data is stale; trading is blocked." : shell?.portfolio.tradingPaused ? "Trading is paused pending human review." : "";

  async function submit() {
    setBusy(true);
    try {
      if (resting) {
        if (kind === "BRACKET") await api("/api/orders/bracket", { method: "POST", body: { symbol: quote.symbol, quantity: q, targetPrice: targetPaise, stopPrice: trigPaise } });
        else await api<{ order: ConditionalOrder }>("/api/orders/open", { method: "POST", body: kind === "TRAILING_STOP" ? { symbol: quote.symbol, side: type, orderType: kind, trailPct, quantity: q } : { symbol: quote.symbol, side: type, orderType: kind, triggerPrice: trigPaise, quantity: q } });
        toast(`${KIND_LABEL[kind]} order placed for ${q} ${quote.symbol}. See Portfolio → Open orders.`, "ok");
        setKey(uid());
        setOpen(false);
        await reload();
        onDone?.();
        return;
      }
      const r = await api<{ order: TradeOrder; approval?: ApprovalRequest; duplicate: boolean }>("/api/trades", { method: "POST", body: { symbol: quote.symbol, type, quantity: q, idempotencyKey: key } });
      if (r.order.status === "EXECUTED") toast(`${type} ${q} ${quote.symbol} executed at ${formatInr(r.order.executionPrice ?? 0)}.`, "ok");
      else if (r.order.status === "PENDING_APPROVAL") toast(r.approval?.deliveryStatus === "FAILED" ? "Held for approval, but the M91 request failed. Open Risk & Approvals to retry." : "Held for human approval via M91. No money moved yet.", "info");
      else toast(`Order ${r.order.status}.`, "info");
      setKey(uid());
      setOpen(false);
      await reload();
      onDone?.();
    } catch (e) {
      toast((e as Error).message, "err");
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>Order panel</CardTitle>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <Button variant={type === "BUY" ? "up" : "ghost"} onClick={() => { setType("BUY"); if (kind !== "MARKET" && kind !== "LIMIT") setKind("MARKET"); }}>Buy</Button>
        <Button variant={type === "SELL" ? "down" : "ghost"} onClick={() => setType("SELL")}>Sell</Button>
      </div>
      <div className="mb-3 flex gap-1" role="tablist" aria-label="Order type">
        {(["MARKET", "LIMIT", "STOP_LOSS", "TRAILING_STOP", "BRACKET"] as OrderKind[]).filter((k) => type === "SELL" || k === "MARKET" || k === "LIMIT").map((k) => (
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`flex-1 rounded-md border px-1.5 py-1 text-[11px] whitespace-nowrap ${kind === k ? "border-accent bg-accent/15 text-fg" : "border-line text-muted"}`}>{KIND_LABEL[k]}</button>
        ))}
      </div>
      <label className="text-xs text-muted" htmlFor="qty">Quantity (whole shares)</label>
      <input id="qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^0-9]/g, ""))} className={inputCls} />
      {resting && kind === "TRAILING_STOP" && (
        <div className="mt-3">
          <label className="text-xs text-muted" htmlFor="trail">Trail below the highest price by (%)</label>
          <input id="trail" inputMode="decimal" value={trail} onChange={(e) => setTrail(e.target.value.replace(/[^0-9.]/g, ""))} className={inputCls} />
          <p className="mt-1 text-[11px] text-muted">Starts at {formatInr(Math.round(quote.price * (1 - (trailPct || 0) / 100)))} and only moves up as the price rises. Sells at market if the price falls to it.</p>
        </div>
      )}
      {resting && kind === "BRACKET" && (
        <div className="mt-3 space-y-2">
          <div><label className="text-xs text-muted" htmlFor="tgt">Target price: sell when it rises to (INR)</label><input id="tgt" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9.]/g, ""))} className={inputCls} /></div>
          <div><label className="text-xs text-muted" htmlFor="trig">Stop-loss: sell when it falls to (INR)</label><input id="trig" inputMode="decimal" value={trigger} onChange={(e) => setTrigger(e.target.value.replace(/[^0-9.]/g, ""))} className={inputCls} /></div>
          <p className="text-[11px] text-muted">Whichever is reached first sells; the other order is cancelled.</p>
        </div>
      )}
      {resting && (kind === "LIMIT" || kind === "STOP_LOSS") && (
        <div className="mt-3">
          <label className="text-xs text-muted" htmlFor="trig">{kind === "STOP_LOSS" ? "Stop-loss trigger price (INR)" : type === "BUY" ? "Buy when price falls to (INR)" : "Sell when price rises to (INR)"}</label>
          <input id="trig" inputMode="decimal" value={trigger} onChange={(e) => setTrigger(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={String((quote.price / 100).toFixed(2))} className={inputCls} />
          <p className="mt-1 text-[11px] text-muted">{kind === "STOP_LOSS" ? "Sells at market when the price falls to this level, to limit your loss." : "Waits until the price is reached, then executes at the market price. No money moves until then."}</p>
        </div>
      )}
      <dl className="mt-3 space-y-1.5 text-sm">
        <Row k="Price (simulated)" v={formatInr(quote.price)} />
        <Row k="Estimated value" v={formatInr(value)} />
        {valid && charges && <Row k={charges.applied ? "Charges (applied)" : "Est. charges (not applied)"} v={formatInr(charges.total)} />}
        <Row k="Available balance" v={formatInr(cash)} />
        <Row k="Current holding" v={`${heldQty} shares`} />
      </dl>
      {needsApproval && (
        <p className="mt-3 flex gap-2 rounded-lg border border-warn/30 bg-warn/10 p-2 text-xs text-warn">
          <AlertTriangle className="h-4 w-4 shrink-0" /> Above {formatInr(settings!.highValueThreshold)}: this will pause as PENDING_APPROVAL until a human answers through M91 ({shell?.m91.mode ?? "mock"} mode).
        </p>
      )}
      {problem && valid === false ? null : problem && <p className="mt-3 text-xs text-down">{problem}</p>}
      <Button className="mt-4 w-full" variant={type === "BUY" ? "up" : "down"} disabled={!!problem} onClick={() => { setKey(uid()); setOpen(true); }}>
        {resting ? `Place ${KIND_LABEL[kind].toLowerCase()} order` : type === "BUY" ? "Review buy" : "Review sell"}
      </Button>
      <p className="mt-2 text-[11px] text-muted">Market orders execute immediately, whatever the size. Risk limits are in <Link href="/settings" className="underline">Settings</Link>. Prices are simulated.</p>


      <Dialog open={open} onClose={() => !busy && setOpen(false)} title={`Confirm ${type} ${quote.symbol}`}
        footer={<><Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button><Button variant="primary" busy={busy} onClick={submit}>{resting ? "Place order" : `Confirm ${type.toLowerCase()}`}</Button></>}>
        <p>{resting ? `${KIND_LABEL[kind]} order: ` : ""}{type} <b className="text-fg">{q}</b> × {quote.symbol} at {kind === "LIMIT" || kind === "STOP_LOSS" ? `trigger ${formatInr(trigPaise)}` : kind === "TRAILING_STOP" ? `trailing ${trailPct}% (now ${formatInr(quote.price)})` : kind === "BRACKET" ? `target ${formatInr(targetPaise)} / stop ${formatInr(trigPaise)}` : formatInr(quote.price)} ≈ <b className="text-fg">{formatInr(value)}</b> of virtual money.</p>
        {needsApproval && <p className="mt-2 text-warn">A human must approve this in M91 before it executes. Nothing is deducted until then.</p>}
        {concWarn && !resting && !settings?.manualApproval && <p className="mt-2 text-warn">Heads-up: this would put about {concPct.toFixed(0)}% of your portfolio in {quote.symbol} (limit {settings!.concentrationPct}%). It will still execute.</p>}
      </Dialog>
    </Card>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="tabular-nums">{v}</dd></div>
);
