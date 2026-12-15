"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApi } from "@/lib/client";
import { formatInr, formatPct } from "@/lib/money";
import { Button, Card, CardTitle, Empty, ErrorState, Skeleton, Stat, Pnl } from "@/components/ui";
import { Donut } from "@/components/charts/charts";
import type { computePortfolio } from "@/services/portfolio";

export default function PortfolioPage() {
  const router = useRouter();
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
    </div>
  );
}
