/** P&L and allocation reports computed from executed orders and current holdings. */
import { stockDef } from "@/config/stocks";
import { repo } from "@/services/database";
import { computePortfolio } from "@/services/portfolio";

export function buildReport() {
  const executed = repo.orders().filter((o) => o.status === "EXECUTED");
  const sells = executed.filter((o) => o.type === "SELL");
  const byMonth = new Map<string, { month: string; realized: number; charges: number; trades: number }>();
  const byStock = new Map<string, { symbol: string; realized: number; charges: number; trades: number; wins: number; losses: number }>();
  for (const o of executed) {
    const m = (o.executedAt ?? o.createdAt).slice(0, 7);
    const mm = byMonth.get(m) ?? { month: m, realized: 0, charges: 0, trades: 0 };
    mm.trades++;
    mm.charges += o.charges ?? 0;
    if (o.type === "SELL") mm.realized += o.realizedPnl ?? 0;
    byMonth.set(m, mm);
    const ss = byStock.get(o.symbol) ?? { symbol: o.symbol, realized: 0, charges: 0, trades: 0, wins: 0, losses: 0 };
    ss.trades++;
    ss.charges += o.charges ?? 0;
    if (o.type === "SELL") {
      ss.realized += o.realizedPnl ?? 0;
      if ((o.realizedPnl ?? 0) > 0) ss.wins++;
      else if ((o.realizedPnl ?? 0) < 0) ss.losses++;
    }
    byStock.set(o.symbol, ss);
  }
  const pnls = sells.map((o) => o.realizedPnl ?? 0);
  const wins = pnls.filter((x) => x > 0).length;
  const p = computePortfolio();
  const sectorMap = new Map<string, number>();
  for (const h of p.holdings) {
    const sec = stockDef(h.symbol)?.sector ?? "Other";
    sectorMap.set(sec, (sectorMap.get(sec) ?? 0) + h.value);
  }
  const invested = p.holdingsValue;
  return {
    totals: {
      realized: pnls.reduce((a, b) => a + b, 0),
      unrealized: p.unrealized,
      charges: executed.reduce((s, o) => s + (o.charges ?? 0), 0),
      executedTrades: executed.length,
      closedTrades: sells.length,
      winRatePct: sells.length ? (wins / sells.length) * 100 : 0,
      best: pnls.length ? Math.max(...pnls) : 0,
      worst: pnls.length ? Math.min(...pnls) : 0,
    },
    byMonth: [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month)),
    byStock: [...byStock.values()].sort((a, b) => b.realized - a.realized),
    sectors: [...sectorMap.entries()].map(([sector, value]) => ({ sector, value, pct: invested ? (value / invested) * 100 : 0 })).sort((a, b) => b.value - a.value),
  };
}
