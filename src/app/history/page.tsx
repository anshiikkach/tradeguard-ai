"use client";
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useApi, fmtTime } from "@/lib/client";
import { formatInr } from "@/lib/money";
import { Card, Empty, ErrorState, Skeleton, inputCls } from "@/components/ui";
import { StatusBadge } from "@/components/trading/bits";
import type { TradeOrder } from "@/types";

export default function HistoryPage() {
  const { data, error, loading, reload } = useApi<{ orders: TradeOrder[]; approvals: Record<string, { status: string; m91Ref?: string; deliveryStatus: string }> }>("/api/trades", { interval: 15000 });
  const [sym, setSym] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const rows = useMemo(() => (data?.orders ?? []).filter((o) => (!sym || o.symbol.includes(sym.toUpperCase())) && (!type || o.type === type) && (!status || o.status === status)), [data, sym, type, status]);
  if (error && !data) return <ErrorState message={error.message} onRetry={() => void reload()} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-bold">Trade History</h1><a href="/api/export?type=trades" download className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-panel2">Download tradebook (CSV)</a></div>
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <input value={sym} onChange={(e) => setSym(e.target.value)} placeholder="Filter by stock" className={`${inputCls} max-w-44`} aria-label="Filter by stock" />
          <select value={type} onChange={(e) => setType(e.target.value)} className={`${inputCls} max-w-36`} aria-label="Filter by type"><option value="">All types</option><option>BUY</option><option>SELL</option></select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} max-w-52`} aria-label="Filter by status"><option value="">All statuses</option>{["CREATED", "PENDING_APPROVAL", "APPROVED", "REJECTED", "EXECUTED", "CANCELLED", "EXPIRED", "FAILED"].map((s) => <option key={s}>{s}</option>)}</select>
        </div>
        {loading || !data ? <Skeleton className="h-60" /> : rows.length === 0 ? <Empty title="No orders found" hint={data.orders.length ? "No orders match these filters." : "Orders appear here once you trade."} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted uppercase"><tr>{["", "Stock", "Type", "Qty", "Exec. price", "Total", "Date", "Status", "Risk", "Approval ref"].map((h, i) => <th key={i} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((o) => (
                  <Fragment key={o.id}>
                    <tr className="cursor-pointer hover:bg-panel2/60" onClick={() => setOpen(open === o.id ? null : o.id)}>
                      <td className="pl-2">{open === o.id ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}</td>
                      <td className="px-3 py-2 font-semibold">{o.symbol}{o.source === "AI" && <span className="ml-1 text-xs text-accent">AI</span>}</td>
                      <td className={`px-3 py-2 font-medium ${o.type === "BUY" ? "text-up" : "text-down"}`}>{o.type}</td>
                      <td className="px-3 py-2 tabular-nums">{o.quantity}</td>
                      <td className="px-3 py-2 tabular-nums">{o.executionPrice ? formatInr(o.executionPrice) : "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{formatInr(o.totalValue)}</td>
                      <td className="px-3 py-2 whitespace-nowrap text-muted">{fmtTime(o.createdAt)}</td>
                      <td className="px-3 py-2"><StatusBadge s={o.status} /></td>
                      <td className="px-3 py-2"><StatusBadge s={o.riskLevel} /></td>
                      <td className="px-3 py-2 font-mono text-xs text-muted">{o.approvalId ? (data.approvals[o.approvalId]?.m91Ref ?? o.approvalId) : "—"}</td>
                    </tr>
                    {open === o.id && (
                      <tr><td /><td colSpan={9} className="pb-3">
                        <ol className="space-y-1 border-l border-line pl-4 text-sm">
                          {o.timeline.map((t, i) => <li key={i}><span className="text-xs text-muted">{fmtTime(t.at)}</span> <StatusBadge s={t.status} /> <span className="text-muted">{t.note}</span></li>)}
                        </ol>
                        {o.charges ? <p className="mt-2 pl-4 text-xs text-muted">Charges: {formatInr(o.charges)}{o.realizedPnl !== undefined ? ` · Realized P&L (after charges): ${formatInr(o.realizedPnl, { sign: true })}` : ""}</p> : null}
                        <p className="mt-2 pl-4 text-xs text-muted">Risk: {o.riskReasons.join(" ")}</p>
                        {o.failureReason && <p className="mt-1 pl-4 text-xs text-down">{o.failureReason}</p>}
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
