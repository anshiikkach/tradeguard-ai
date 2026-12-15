import { stockDef } from "@/config/stocks";
import { nowIso } from "@/lib/util";
import { repo } from "@/services/database";
import { getQuote } from "@/services/market";
import type { Paise } from "@/types";

export interface HoldingView {
  symbol: string;
  name: string;
  quantity: number;
  avgPrice: Paise;
  totalCost: Paise;
  price: Paise;
  prevClose: Paise;
  value: Paise;
  pnl: Paise;
  pnlPct: number;
  dailyPnl: Paise;
  allocationPct: number;
}

export function computePortfolio() {
  const wallet = repo.wallet();
  const holdings: HoldingView[] = repo.holdings().map((h) => {
    const q = getQuote(h.symbol);
    const value = q.price * h.quantity;
    return {
      symbol: h.symbol,
      name: stockDef(h.symbol)?.name ?? h.symbol,
      quantity: h.quantity,
      avgPrice: Math.round(h.totalCost / h.quantity),
      totalCost: h.totalCost,
      price: q.price,
      prevClose: q.prevClose,
      value,
      pnl: value - h.totalCost,
      pnlPct: h.totalCost ? ((value - h.totalCost) / h.totalCost) * 100 : 0,
      dailyPnl: (q.price - q.prevClose) * h.quantity,
      allocationPct: 0,
    };
  });
  const holdingsValue = holdings.reduce((s, h) => s + h.value, 0);
  const totalValue = wallet.availableBalance + holdingsValue;
  holdings.forEach((h) => (h.allocationPct = totalValue ? (h.value / totalValue) * 100 : 0));
  const invested = holdings.reduce((s, h) => s + h.totalCost, 0);
  const unrealized = holdingsValue - invested;
  const realized = repo
    .orders()
    .filter((o) => o.status === "EXECUTED" && o.type === "SELL")
    .reduce((s, o) => s + (o.realizedPnl ?? 0), 0);
  const dailyPnl = holdings.reduce((s, h) => s + h.dailyPnl, 0);
  const dayBase = totalValue - dailyPnl;
  const allocation = [
    { label: "Cash", value: wallet.availableBalance, pct: totalValue ? (wallet.availableBalance / totalValue) * 100 : 100 },
    ...holdings.map((h) => ({ label: h.symbol, value: h.value, pct: h.allocationPct })),
  ];
  return {
    cash: wallet.availableBalance,
    initialBalance: wallet.initialBalance,
    holdingsValue,
    totalValue,
    invested,
    unrealized,
    realized,
    overallPnl: totalValue - wallet.initialBalance,
    overallPnlPct: ((totalValue - wallet.initialBalance) / wallet.initialBalance) * 100,
    dailyPnl,
    dailyPnlPct: dayBase > 0 ? (dailyPnl / dayBase) * 100 : 0,
    tradingPaused: wallet.tradingPaused,
    pauseReason: wallet.pauseReason,
    holdings,
    allocation,
  };
}

/** Append a portfolio value point for the performance chart (identical values are throttled to one per minute). */
export function recordSnapshot() {
  const value = computePortfolio().totalValue;
  const snaps = repo.snapshots();
  const last = snaps[snaps.length - 1];
  if (last && last.value === value && Date.now() - new Date(last.at).getTime() < 60_000) return;
  repo.addSnapshot({ at: nowIso(), value });
}
