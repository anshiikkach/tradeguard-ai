import type { Paise } from "@/types";

export const toPaise = (inr: number): Paise => Math.round(inr * 100);
export const toInr = (p: Paise) => p / 100;

export function formatInr(p: Paise, opts: { sign?: boolean; compact?: boolean } = {}): string {
  const v = p / 100;
  const s = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
    minimumFractionDigits: opts.compact ? 0 : 2,
    notation: opts.compact ? "compact" : "standard",
  }).format(Math.abs(v));
  if (v < 0) return `-${s}`;
  return opts.sign && v > 0 ? `+${s}` : s;
}

export const formatPct = (n: number, sign = true) => `${sign && n > 0 ? "+" : ""}${n.toFixed(2)}%`;
