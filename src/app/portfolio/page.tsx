"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, fmtTime, useApi } from "@/lib/client";
import { formatInr, formatPct } from "@/lib/money";
import { Button, Card, CardTitle, Empty, ErrorState, Skeleton, Stat, Pnl } from "@/components/ui";
import { Donut } from "@/components/charts/charts";
import { AlertForm } from "@/components/trading/alert-form";
import { StatusBadge } from "@/components/trading/bits";
import { useToast } from "@/components/ui/toast";
import type { ConditionalOrder, FundTx, PriceAlert } from "@/types";
import { useState } from "react";
import { inputCls } from "@/components/ui";
import type { computePortfolio } from "@/services/portfolio";

export default function PortfolioPage() {
  const router = useRouter();
  const toast = useToast();
  const alerts = useApi<{ alerts: (PriceAlert & { currentPrice: number })[] }>("/api/alerts", { interval: 10000 });
  const { data, error, loading, reload } = useApi<{ portfolio: ReturnType<typeof computePortfolio> }>("/api/portfolio", { interval: 20000 });
  const open = useApi<{ orders: (ConditionalOrder & { currentPrice: number })[] }>("/api/orders/open", { interval: 10000 });
  const funds = useApi<{ balance: number; history: FundTx[] }>("/api/funds");
  const [amt, setAmt] = useState("");
  async function moveFunds(type: "DEPOSIT" | "WITHDRAW") {
    const n = Number(amt);
    if (!Number.isFinite(n) || n <= 0) return toast("Enter an amount above zero.", "err");
    try {
      await api("/api/funds", { method: "POST", body: { type, amount: Math.round(n * 100) } });
      toast(type === "DEPOSIT" ? "Virtual funds added." : "Virtual funds withdrawn.", "ok");
      setAmt("");
      await Promise.all([funds.reload(), reload()]);
    } catch (e) { toast((e as Error).message, "err"); }
  }
  if (error && !data) return <ErrorState message={error.message} onRetry={() => void reload()} />;
  if (loading || !data) return <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const p = data.portfolio;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Portfolio</h1>
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Portfolio value" value={formatInr(p.totalValue)} />
        <Stat label="Available cash" value={formatInr(p.cash)} />
        <Stat label="Total investment" value={formatInr(p.invested)} />
        <Stat label="Realized P&L" value={formatInr(p.realized, { sign: true })} tone={p.realized > 0 ? "up" : p.realized < 0 ? "down" : undefined} />
        <Stat label="Unrealized P&L" value={formatInr(p.unrealized, { sign: true })} tone={p.unrealized > 0 ? "up" : p.unrealized < 0 ? "down" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>Holdings</CardTitle>
          {p.holdings.length === 0 ? <Empty title="No holdings yet" hint="Buy a stock from Markets to see it here." action={<Link href="/markets"><Button variant="primary">Explore markets</Button></Link>} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted uppercase"><tr>{["Stock", "Qty", "Avg price", "Price", "Value", "P&L", ""].map((h, i) => <th key={i} className={`px-3 py-2 font-medium ${i ? "text-right" : "text-left"}`}>{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {p.holdings.map((h) => (
                    <tr key={h.symbol}>
                      <td className="px-3 py-2"><b>{h.symbol}</b><p className="text-xs text-muted">{h.name}</p></td>
                      <td className="px-3 py-2 text-right tabular-nums">{h.quantity}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatInr(h.avgPrice)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatInr(h.price)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatInr(h.value)}</td>
                      <td className="px-3 py-2 text-right tabular-nums"><Pnl value={h.pnl}>{formatInr(h.pnl, { sign: true })}<br /><span className="text-xs">{formatPct(h.pnlPct)}</span></Pnl></td>
                      <td className="px-3 py-2 text-right"><Button size="sm" onClick={() => router.push(`/markets?symbol=${h.symbol}&type=SELL`)}>Trade</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card>
          <CardTitle>Allocation</CardTitle>
          <Donut items={p.allocation} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardTitle>Virtual funds</CardTitle>
          <p className="text-xs text-muted">Paper money only. No real payments, banks or UPI.</p>
          <input inputMode="decimal" aria-label="Amount in INR" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Amount (INR)" className={`${inputCls} mt-2`} />
          <div className="mt-2 grid grid-cols-2 gap-2"><Button variant="up" onClick={() => void moveFunds("DEPOSIT")}>Add funds</Button><Button onClick={() => void moveFunds("WITHDRAW")}>Withdraw</Button></div>
          {funds.data && funds.data.history.length > 0 && <ul className="mt-3 space-y-1 text-xs text-muted">{funds.data.history.slice(0, 4).map((f) => <li key={f.id} className="flex justify-between"><span>{f.type === "DEPOSIT" ? "Added" : "Withdrew"} · {fmtTime(f.at)}</span><span className="tabular-nums">{formatInr(f.amount)}</span></li>)}</ul>}
          <a href="/api/export?type=funds" download className="mt-2 inline-block text-xs text-accent underline">Download funds ledger (CSV)</a>
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle>Open orders (limit &amp; stop-loss)</CardTitle>
          {!open.data || open.data.orders.length === 0 ? <Empty title="No open orders" hint="In the order panel on a stock page, choose Limit or Stop-loss to place a resting order." /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted uppercase"><tr>{["Stock", "Order", "Trigger", "Now", "Status", ""].map((h, i) => <th key={i} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {open.data.orders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-3 py-2 font-semibold">{o.symbol}</td>
                      <td className="px-3 py-2">{o.orderType === "STOP_LOSS" ? "Stop-loss" : o.orderType === "TRAILING_STOP" ? `Trailing ${o.trailPct}%` : o.ocoLeg ? `${o.ocoLeg === "TARGET" ? "Target" : "Stop"} (pair)` : "Limit"} {o.side} {o.quantity}</td>
                      <td className="px-3 py-2 tabular-nums">{o.direction === "BELOW" ? "≤" : "≥"} {formatInr(o.triggerPrice)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatInr(o.currentPrice)}</td>
                      <td className="px-3 py-2"><StatusBadge s={o.status === "OPEN" ? "PENDING" : o.status === "TRIGGERED" ? "EXECUTED" : o.status} /> <span className="text-xs text-muted">{o.status === "TRIGGERED" ? `at ${formatInr(o.firedPrice ?? 0)}` : o.status === "FAILED" ? (o.failureReason ?? "") : o.status.toLowerCase()}</span></td>
                      <td className="px-3 py-2 text-right">{o.status === "OPEN" && <Button size="sm" onClick={async () => { try { await api(`/api/orders/open/${o.id}/cancel`, { method: "POST" }); toast("Order cancelled.", "ok"); await open.reload(); } catch (e) { toast((e as Error).message, "err"); } }}>Cancel</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardTitle>Set a price alert</CardTitle>
          <AlertForm onCreated={() => void alerts.reload()} />
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle>Price alerts</CardTitle>
          {!alerts.data || alerts.data.alerts.length === 0 ? <Empty title="No price alerts yet" hint="Example: price is 500, you want to buy at 450. Set 'falls to or below 450' and M91 alerts you when it hits." /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted uppercase"><tr>{["Stock", "Condition", "Now", "Plan", "Status", ""].map((h, i) => <th key={i} className="px-3 py-2 text-left font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {alerts.data.alerts.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-2 font-semibold">{a.symbol}</td>
                      <td className="px-3 py-2 tabular-nums">{a.direction === "BELOW" ? "≤" : "≥"} {formatInr(a.targetPrice)}</td>
                      <td className="px-3 py-2 tabular-nums">{formatInr(a.currentPrice)}</td>
                      <td className="px-3 py-2">{a.side}{a.quantity ? ` ${a.quantity}` : ""}</td>
                      <td className="px-3 py-2"><StatusBadge s={a.status === "ACTIVE" ? "PENDING" : a.status === "TRIGGERED" ? "APPROVED" : "CANCELLED"} /> <span className="text-xs text-muted">{a.status === "TRIGGERED" ? `hit ${formatInr(a.triggeredPrice ?? 0)} · ${fmtTime(a.triggeredAt)}` : a.status.toLowerCase()}</span></td>
                      <td className="px-3 py-2 text-right">{a.status === "ACTIVE" && <Button size="sm" onClick={async () => { try { await api(`/api/alerts/${a.id}/cancel`, { method: "POST" }); toast("Alert cancelled.", "ok"); await alerts.reload(); } catch (e) { toast((e as Error).message, "err"); } }}>Cancel</Button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
