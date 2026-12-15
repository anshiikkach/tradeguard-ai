"use client";
import { useApi } from "@/lib/client";
import { formatInr } from "@/lib/money";
import { Card, CardTitle, Empty, ErrorState, Pnl, Skeleton, Stat } from "@/components/ui";

interface Report {
  totals: { realized: number; unrealized: number; charges: number; executedTrades: number; closedTrades: number; winRatePct: number; best: number; worst: number };
  byMonth: { month: string; realized: number; charges: number; trades: number }[];
  byStock: { symbol: string; realized: number; charges: number; trades: number; wins: number; losses: number }[];
  sectors: { sector: string; value: number; pct: number }[];
}

export default function ReportsPage() {
  const { data, error, loading, reload } = useApi<Report>("/api/reports", { interval: 30000 });
  if (error && !data) return <ErrorState message={error.message} onRetry={() => void reload()} />;
  if (loading || !data) return <Skeleton className="h-96" />;
  const t = data.totals;
  const tone = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : undefined);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Reports</h1>
        <a href="/api/export?type=trades" download className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-panel2">Download tradebook (CSV)</a>
      </div>
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Realized P&L" value={formatInr(t.realized, { sign: true })} tone={tone(t.realized)} />
        <Stat label="Unrealized P&L" value={formatInr(t.unrealized, { sign: true })} tone={tone(t.unrealized)} />
        <Stat label="Charges paid" value={formatInr(t.charges)} />
        <Stat label="Executed trades" value={t.executedTrades} sub={`${t.closedTrades} closed`} />
        <Stat label="Win rate" value={t.closedTrades ? `${t.winRatePct.toFixed(0)}%` : "—"} />
        <Stat label="Best / worst" value={t.closedTrades ? `${formatInr(t.best, { sign: true })}` : "—"} sub={t.closedTrades ? `worst ${formatInr(t.worst, { sign: true })}` : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Realized P&amp;L by month</CardTitle>
          {data.byMonth.length === 0 ? <Empty title="No trades yet" hint="Sell something to see realized P&L." /> : (
            <table className="w-full text-sm"><thead className="text-xs text-muted uppercase"><tr><th className="px-3 py-2 text-left font-medium">Month</th><th className="px-3 py-2 text-right font-medium">Trades</th><th className="px-3 py-2 text-right font-medium">Charges</th><th className="px-3 py-2 text-right font-medium">Realized</th></tr></thead>
              <tbody className="divide-y divide-line">{data.byMonth.map((m) => <tr key={m.month}><td className="px-3 py-2">{m.month}</td><td className="px-3 py-2 text-right tabular-nums">{m.trades}</td><td className="px-3 py-2 text-right tabular-nums">{formatInr(m.charges)}</td><td className="px-3 py-2 text-right tabular-nums"><Pnl value={m.realized}>{formatInr(m.realized, { sign: true })}</Pnl></td></tr>)}</tbody></table>
          )}
        </Card>
        <Card>
          <CardTitle>By stock</CardTitle>
          {data.byStock.length === 0 ? <Empty title="No trades yet" /> : (
            <table className="w-full text-sm"><thead className="text-xs text-muted uppercase"><tr><th className="px-3 py-2 text-left font-medium">Stock</th><th className="px-3 py-2 text-right font-medium">Trades</th><th className="px-3 py-2 text-right font-medium">W / L</th><th className="px-3 py-2 text-right font-medium">Realized</th></tr></thead>
              <tbody className="divide-y divide-line">{data.byStock.map((s) => <tr key={s.symbol}><td className="px-3 py-2 font-semibold">{s.symbol}</td><td className="px-3 py-2 text-right tabular-nums">{s.trades}</td><td className="px-3 py-2 text-right tabular-nums">{s.wins} / {s.losses}</td><td className="px-3 py-2 text-right tabular-nums"><Pnl value={s.realized}>{formatInr(s.realized, { sign: true })}</Pnl></td></tr>)}</tbody></table>
          )}
        </Card>
      </div>
      <Card>
        <CardTitle>Sector allocation (of invested value)</CardTitle>
        {data.sectors.length === 0 ? <Empty title="No holdings" hint="Buy stocks to see your sector mix." /> : (
          <ul className="space-y-2">{data.sectors.map((s) => (
            <li key={s.sector} className="text-sm"><div className="flex justify-between"><span>{s.sector}</span><span className="tabular-nums text-muted">{formatInr(s.value)} · {s.pct.toFixed(1)}%</span></div><div className="mt-1 h-2 rounded bg-panel2"><div className="h-2 rounded bg-accent" style={{ width: `${Math.min(100, s.pct)}%` }} /></div></li>
          ))}</ul>
        )}
      </Card>
      <p className="text-xs text-muted">Realized P&amp;L is net of simulated charges when charges are enabled. All figures are paper trading on simulated prices.</p>
    </div>
  );
}
