/**
 * Simulated market indices. NOT the real NSE/BSE indices: each one is an equal-weighted basket of this app's
 * simulated stocks, scaled to a familiar starting level so the screen feels like a real trading site.
 */
import { getCandles } from "@/services/market";

export interface IndexDef {
  id: string;
  name: string;
  base: number;
  symbols: string[];
}

export const INDEX_DEFS: IndexDef[] = [
  { id: "NIFTY50", name: "NIFTY 50", base: 22000, symbols: ["RELIANCE", "TCS", "INFY", "HDFCBANK", "SBIN", "ITC", "WIPRO", "TATAMOTORS", "AXISBANK", "ICICIBANK"] },
  { id: "SENSEX", name: "SENSEX", base: 73500, symbols: ["RELIANCE", "TCS", "INFY", "HDFCBANK", "SBIN", "ITC", "TATAMOTORS", "AXISBANK", "ICICIBANK"] },
  { id: "BANKNIFTY", name: "BANK NIFTY", base: 48000, symbols: ["HDFCBANK", "SBIN", "AXISBANK", "ICICIBANK"] },
  { id: "NIFTYIT", name: "NIFTY IT", base: 35000, symbols: ["TCS", "INFY", "WIPRO"] },
];

const WINDOW = 90;

export function getIndices() {
  return INDEX_DEFS.map((d) => {
    const series = d.symbols.map((s) => getCandles(s, WINDOW + 1));
    const days = series[0].length;
    const level = (i: number) => d.base * (series.reduce((sum, c) => sum + c[i].close / c[0].close, 0) / series.length);
    const points = Array.from({ length: days }, (_, i) => ({ at: series[0][i].time, value: Math.round(level(i) * 100) / 100 }));
    const now = points[points.length - 1].value;
    const prev = points[points.length - 2].value;
    return {
      id: d.id,
      name: d.name,
      level: now,
      change: Math.round((now - prev) * 100) / 100,
      changePct: ((now - prev) / prev) * 100,
      series: points,
      simulated: true as const,
    };
  });
}

/** NSE cash-market hours (Mon-Fri 09:15-15:30 IST), shown for information only. Paper trading works at any time. */
export function marketHours(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600_000);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const open = day >= 1 && day <= 5 && mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
  return { open, label: open ? "NSE hours: open" : "NSE hours: closed", note: "Information only. Paper trading on simulated prices works at any time." };
}
