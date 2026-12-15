"use client";
import Link from "next/link";
import { formatInr, formatPct } from "@/lib/money";
import { Badge, Pnl } from "@/components/ui";

const TONES: Record<string, "up" | "down" | "warn" | "accent" | "muted"> = {
  EXECUTED: "up", APPROVED: "up", ACKNOWLEDGED: "accent", RESOLVED: "up",
  PENDING_APPROVAL: "warn", PENDING: "warn", OPEN: "warn", CREATED: "muted",
  REJECTED: "down", FAILED: "down", EXPIRED: "muted", CANCELLED: "muted",
  LOW: "up", MEDIUM: "accent", HIGH: "warn", CRITICAL: "down",
  SENT: "up", MOCK_SENT: "accent",
};
export const StatusBadge = ({ s }: { s: string }) => <Badge tone={TONES[s] ?? "muted"}>{s.replace("_", " ")}</Badge>;

export const Change = ({ change, pct }: { change: number; pct: number }) => (
  <Pnl value={change} className="tabular-nums">{formatInr(change, { sign: true })} ({formatPct(pct)})</Pnl>
);

export const SymbolLink = ({ symbol }: { symbol: string }) => (
  <Link href={`/markets?symbol=${symbol}`} className="font-semibold text-accent hover:underline">{symbol}</Link>
);
