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
import type { PriceAlert } from "@/types";
import type { computePortfolio } from "@/services/portfolio";

export default function PortfolioPage() {
  const router = useRouter();
  const toast = useToast();
  const alerts = useApi<{ alerts: (PriceAlert & { currentPrice: number })[] }>("/api/alerts", { interval: 10000 });
  const { data, error, loading, reload } = useApi<{ portfolio: ReturnType<typeof computePortfolio> }>("/api/portfolio", { interval: 20000 });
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
