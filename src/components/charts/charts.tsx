"use client";
import { useEffect, useRef } from "react";
import { AreaSeries, CandlestickSeries, ColorType, createChart, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import type { Candle } from "@/types";

const base = {
  layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8a9ab5", fontSize: 11 },
  grid: { vertLines: { color: "#1a2740" }, horzLines: { color: "#1a2740" } },
  rightPriceScale: { borderColor: "#22304a" },
  timeScale: { borderColor: "#22304a" },
} as const;

export function CandleChart({ candles, height = 340 }: { candles: Candle[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const chart: IChartApi = createChart(ref.current, { ...base, height, autoSize: true });
    const s = chart.addSeries(CandlestickSeries, { upColor: "#22c55e", downColor: "#ef4444", borderVisible: false, wickUpColor: "#22c55e", wickDownColor: "#ef4444" });
    s.setData(candles.map((c) => ({ time: c.time, open: c.open / 100, high: c.high / 100, low: c.low / 100, close: c.close / 100 })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [candles, height]);
  return <div ref={ref} style={{ height }} role="img" aria-label="Candlestick chart of simulated prices" />;
}

export function ValueChart({ points, height = 220 }: { points: { at: string; value: number }[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current || points.length === 0) return;
    const chart = createChart(ref.current, { ...base, height, autoSize: true, timeScale: { ...base.timeScale, timeVisible: true, secondsVisible: false } });
    const s = chart.addSeries(AreaSeries, { lineColor: "#38bdf8", topColor: "rgba(56,189,248,0.3)", bottomColor: "rgba(56,189,248,0)", lineWidth: 2 });
    const seen = new Set<number>();
    const data = points
      .map((p) => ({ time: Math.floor(new Date(p.at).getTime() / 1000) as UTCTimestamp, value: p.value / 100 }))
      .filter((p) => (seen.has(p.time) ? false : (seen.add(p.time), true)));
    s.setData(data);
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [points, height]);
  return <div ref={ref} style={{ height }} role="img" aria-label="Portfolio value over time" />;
}

const PALETTE = ["#38bdf8", "#22c55e", "#f59e0b", "#a78bfa", "#f472b6", "#fb923c", "#2dd4bf", "#facc15", "#94a3b8", "#60a5fa", "#34d399"];

export function Donut({ items }: { items: { label: string; pct: number }[] }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const offsets = items.map((_, i) => items.slice(0, i).reduce((sum, x) => sum + (Math.max(0, x.pct) / 100) * c, 0));
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg viewBox="0 0 140 140" className="h-40 w-40 -rotate-90" role="img" aria-label="Portfolio allocation">
        <circle cx="70" cy="70" r={r} fill="none" stroke="#1a2740" strokeWidth="18" />
        {items.map((it, i) => {
          const len = (Math.max(0, it.pct) / 100) * c;
          return <circle key={it.label} cx="70" cy="70" r={r} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="18" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offsets[i]} />;
        })}
      </svg>
      <ul className="space-y-1 text-sm">
        {items.map((it, i) => (
          <li key={it.label} className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="w-24">{it.label}</span>
            <span className="tabular-nums text-muted">{it.pct.toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
