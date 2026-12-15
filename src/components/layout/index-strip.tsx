"use client";
import { TrendingDown, TrendingUp } from "lucide-react";
import { useApi } from "@/lib/client";
import { cn } from "@/components/ui";

export const fmtLevel = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface IndexView {
  id: string;
  name: string;
  level: number;
  change: number;
  changePct: number;
  series: { at: string; value: number }[];
}

/** Ticker strip under the top bar: NIFTY 50, SENSEX, BANK NIFTY, NIFTY IT (simulated). */
export function IndexStrip() {
  const { data } = useApi<{ indices: IndexView[]; hours: { open: boolean; label: string; note: string } }>("/api/indices", { interval: 30000 });
  if (!data) return <div className="h-8 border-b border-line" />;
  return (
    <div className="flex items-center gap-5 overflow-x-auto border-b border-line bg-panel/60 px-4 py-1.5 text-xs whitespace-nowrap" aria-label="Market indices (simulated)">
      {data.indices.map((i) => {
        const up = i.change >= 0;
        return (
          <span key={i.id} className="flex items-center gap-1.5">
            <b className="text-muted">{i.name}</b>
            <span className="tabular-nums">{fmtLevel(i.level)}</span>
            <span className={cn("flex items-center gap-0.5 tabular-nums", up ? "text-up" : "text-down")}>
              {up ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
              {up ? "+" : ""}{fmtLevel(i.change)} ({up ? "+" : ""}{i.changePct.toFixed(2)}%)
            </span>
          </span>
        );
      })}
      <span className="ml-auto flex items-center gap-1.5 text-muted" title={data.hours.note}>
        <span className={cn("h-1.5 w-1.5 rounded-full", data.hours.open ? "bg-up" : "bg-muted")} />{data.hours.label} · simulated
      </span>
    </div>
  );
}
