"use client";
import Link from "next/link";
import { Bot, LineChart, ShieldCheck, ShoppingCart } from "lucide-react";
import { Badge, Button, Card, CardTitle, Empty, ErrorState, Skeleton, Stat, Pnl } from "@/components/ui";
import { ValueChart } from "@/components/charts/charts";
import { useShell } from "@/components/layout/app-shell";
import { Change, StatusBadge, SymbolLink } from "@/components/trading/bits";
import { formatInr, formatPct } from "@/lib/money";
import { fmtTime } from "@/lib/client";

export default function Dashboard() {
  const { data: d, error, loading, reload } = useShell();
  if (error && !d) return <ErrorState message={error.message} onRetry={() => void reload()} />;
  if (loading || !d) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const p = d.portfolio;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Dashboard</h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/markets"><Button variant="up"><ShoppingCart className="h-4 w-4" /> Buy Stock</Button></Link>
          <Link href="/markets"><Button><LineChart className="h-4 w-4" /> Explore Markets</Button></Link>
          <Link href="/ai-assistant"><Button><Bot className="h-4 w-4" /> Ask AI</Button></Link>
          <Link href="/approvals"><Button variant={d.pendingApprovals.length ? "warn" : "ghost"}><ShieldCheck className="h-4 w-4" /> View Approvals{d.pendingApprovals.length ? ` (${d.pendingApprovals.length})` : ""}</Button></Link>
        </div>
      </div>

      {(p.tradingPaused || d.market.failing) && (
        <div className="rounded-xl border border-down/40 bg-down/10 p-3 text-sm">
          {p.tradingPaused && <p><b>Trading is paused.</b> {p.pauseReason} A human must approve resuming in <Link href="/approvals" className="underline">Risk & Approvals</Link>.</p>}
          {d.market.failing && <p><b>Market data unavailable.</b> Trades are blocked until data recovers.</p>}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Portfolio value" value={formatInr(p.totalValue)} sub={`Started with ${formatInr(p.initialBalance, { compact: true })}`} />
        <Stat label="Available balance" value={formatInr(p.cash)} />
        <Stat label="Invested" value={formatInr(p.invested)} sub={`${p.holdings.length} holdings`} />
        <Stat label="Daily P&L" value={formatInr(p.dailyPnl, { sign: true })} sub={formatPct(p.dailyPnlPct)} tone={p.dailyPnl > 0 ? "up" : p.dailyPnl < 0 ? "down" : undefined} />
        <Stat label="Overall P&L" value={formatInr(p.overallPnl, { sign: true })} sub={formatPct(p.overallPnlPct)} tone={p.overallPnl > 0 ? "up" : p.overallPnl < 0 ? "down" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle right={<span className="text-xs text-muted">since demo start</span>}>Portfolio performance</CardTitle>
          {d.snapshots.length < 2 ? <Empty title="Not enough data yet" hint="Place a trade and the performance line will start to build." /> : <ValueChart points={d.snapshots} />}
        </Card>
        <Card>
          <CardTitle>Pending human approvals</CardTitle>
          {d.pendingApprovals.length === 0 ? <Empty title="Nothing waiting" hint="High-risk trades will appear here until a human answers via M91." /> : (
            <ul className="space-y-2">
              {d.pendingApprovals.slice(0, 4).map((a) => (
                <li key={a.id} className="rounded-lg border border-warn/30 bg-warn/5 p-2 text-sm">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-xs text-muted">Expires {fmtTime(a.expiresAt)}</p>
                </li>
              ))}
              <Link href="/approvals" className="text-sm text-accent underline">Open approval center</Link>
            </ul>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardTitle>Top gainers</CardTitle>
          <ul className="space-y-2 text-sm">{d.gainers.map((q) => <li key={q.symbol} className="flex justify-between"><SymbolLink symbol={q.symbol} /><span className="tabular-nums">{formatInr(q.price)} <Pnl value={q.changePct}>{formatPct(q.changePct)}</Pnl></span></li>)}</ul>
        </Card>
        <Card>
          <CardTitle>Top losers</CardTitle>
          <ul className="space-y-2 text-sm">{d.losers.map((q) => <li key={q.symbol} className="flex justify-between"><SymbolLink symbol={q.symbol} /><span className="tabular-nums">{formatInr(q.price)} <Pnl value={q.changePct}>{formatPct(q.changePct)}</Pnl></span></li>)}</ul>
        </Card>
        <Card>
          <CardTitle right={<Badge tone={d.market.failing ? "down" : "accent"}>{d.market.failing ? "data failure" : "simulated"}</Badge>}>Market overview</CardTitle>
          <ul className="space-y-1.5 text-sm">{d.quotes.slice(0, 6).map((q) => <li key={q.symbol} className="flex justify-between"><SymbolLink symbol={q.symbol} /><Change change={q.change} pct={q.changePct} /></li>)}</ul>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle right={<Link href="/history" className="text-xs text-accent underline">All trades</Link>}>Recent trades</CardTitle>
          {d.recentTrades.length === 0 ? <Empty title="No trades yet" hint="Buy your first stock from Markets." /> : (
            <ul className="divide-y divide-line text-sm">{d.recentTrades.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 py-2">
                <span><b className={o.type === "BUY" ? "text-up" : "text-down"}>{o.type}</b> {o.quantity} {o.symbol} <span className="text-muted">· {formatInr(o.totalValue)}</span></span>
                <StatusBadge s={o.status} />
              </li>))}</ul>
          )}
        </Card>
        <Card>
          <CardTitle right={<Badge tone={d.m91.mode === "real" ? (d.m91.configured ? "up" : "down") : "accent"}>M91 {d.m91.mode}</Badge>}>Recent risk events</CardTitle>
          {d.riskEvents.length === 0 ? <Empty title="No risk events" hint="Rules: high value, daily loss, price drop, concentration, market data failure." /> : (
            <ul className="space-y-2 text-sm">{d.riskEvents.map((e) => <li key={e.id} className="flex items-start justify-between gap-2"><span>{e.description}</span><StatusBadge s={e.status} /></li>)}</ul>
          )}
          <p className="mt-3 text-xs text-muted">{d.m91.note}</p>
        </Card>
      </div>
    </div>
  );
}
