"use client";
import { useState } from "react";
import { AlertTriangle, Check, Clock, Play, RefreshCcw, ShieldAlert, X } from "lucide-react";
import { api, fmtTime, useApi } from "@/lib/client";
import { formatInr } from "@/lib/money";
import { Badge, Button, Card, CardTitle, Empty, ErrorState, Skeleton, cn } from "@/components/ui";
import { StatusBadge } from "@/components/trading/bits";
import { useToast } from "@/components/ui/toast";
import { useShell } from "@/components/layout/app-shell";
import type { ActivityLog, ApprovalRequest, RiskEvent } from "@/types";

interface Data {
  approvals: (ApprovalRequest & { orderStatus?: string })[];
  riskEvents: RiskEvent[];
  activity: ActivityLog[];
  m91: { mode: "mock" | "real"; configured: boolean; note: string };
  market: { failing: boolean };
  tradingPaused: boolean;
  pauseReason?: string;
  demoMode: boolean;
  scenarios: { id: string; title: string; description: string }[];
}

const TABS = ["PENDING", "APPROVED", "REJECTED", "EXPIRED", "FAILED DELIVERY"] as const;

export default function ApprovalsPage() {
  const toast = useToast();
  const { reload: reloadShell } = useShell();
  const { data, error, loading, reload } = useApi<Data>("/api/approvals", { interval: 4000 });
  const [tab, setTab] = useState<(typeof TABS)[number]>("PENDING");
  const [busy, setBusy] = useState<string | null>(null);

  async function act(key: string, fn: () => Promise<unknown>, okMsg?: string) {
    setBusy(key);
    try {
      const r = await fn();
      if (okMsg) toast(okMsg, "ok");
      return r;
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(null);
      await reload();
      await reloadShell();
    }
  }

  if (error && !data) return <ErrorState message={error.message} onRetry={() => void reload()} />;
  if (loading || !data) return <Skeleton className="h-96" />;

  const failedDelivery = (a: Data["approvals"][number]) => a.deliveryStatus === "FAILED" && a.status === "PENDING";
  const filtered = data.approvals.filter((a) => (tab === "FAILED DELIVERY" ? failedDelivery(a) : tab === "APPROVED" ? a.status === "APPROVED" || a.status === "ACKNOWLEDGED" : a.status === tab && !(tab === "PENDING" && failedDelivery(a))));
  const count = (t: (typeof TABS)[number]) => data.approvals.filter((a) => (t === "FAILED DELIVERY" ? failedDelivery(a) : t === "APPROVED" ? a.status === "APPROVED" || a.status === "ACKNOWLEDGED" : a.status === t && !(t === "PENDING" && failedDelivery(a)))).length;
  const history = data.approvals.filter((a) => a.respondedAt && a.status !== "CANCELLED");
  const mock = data.m91.mode === "mock";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Risk & Approvals</h1>
        <div className="flex items-center gap-2">
          <Badge tone={mock ? "accent" : data.m91.configured ? "up" : "down"}>M91 {data.m91.mode.toUpperCase()} MODE</Badge>
          {data.tradingPaused && <Badge tone="down">TRADING PAUSED</Badge>}
          {data.market.failing && <Badge tone="down">MARKET DATA FAILURE</Badge>}
        </div>
      </div>
      <p className={cn("rounded-lg border p-3 text-sm", mock ? "border-accent/30 bg-accent/10 text-accent" : "border-line bg-panel text-muted")}>
        {data.m91.note} {mock ? "The approve/reject buttons below simulate the human answering in the M91 app." : "Approvals can only be answered by a human in the M91 app; there is no local bypass."}
      </p>
      {data.tradingPaused && <p className="rounded-lg border border-down/40 bg-down/10 p-3 text-sm"><b>Trading paused:</b> {data.pauseReason}</p>}

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => <Button key={t} size="sm" variant={tab === t ? "primary" : "ghost"} onClick={() => setTab(t)}>{t[0] + t.slice(1).toLowerCase()} ({count(t)})</Button>)}
      </div>

      {filtered.length === 0 ? <Card><Empty title={`No ${tab.toLowerCase()} requests`} hint="High-risk trades and risk events will show up here." /></Card> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {filtered.map((a) => (
            <Card key={a.id} className={cn(a.status === "PENDING" && "border-warn/40")}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{a.title}</p>
                  <p className="text-xs text-muted">{a.kind.replace("_", " ")} {a.symbol && `· ${a.symbol}`}</p>
                </div>
                <div className="flex flex-col items-end gap-1"><StatusBadge s={a.status} /><StatusBadge s={a.deliveryStatus} /></div>
              </div>
              <p className="mt-2 text-sm text-muted"><ShieldAlert className="mr-1 inline h-4 w-4 text-warn" />{a.riskReason}</p>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                {a.tradeType && <Kv k="Trade" v={`${a.tradeType} ${a.quantity} ${a.symbol}`} />}
                {a.tradeValue ? <Kv k="Value" v={formatInr(a.tradeValue)} /> : null}
                <Kv k="Created" v={fmtTime(a.createdAt)} />
                <Kv k="Expires" v={fmtTime(a.expiresAt)} />
                <Kv k="M91 reference" v={a.m91Ref ?? "—"} mono />
                <Kv k="Correlation id" v={a.customId} mono />
                {a.decision && <Kv k="Human decision" v={`${a.decision}${a.responder ? ` (${a.responder})` : ""}`} />}
                {a.respondedAt && <Kv k="Responded" v={fmtTime(a.respondedAt)} />}
              </dl>
              {a.deliveryError && <p className="mt-2 flex gap-1 text-xs text-down"><AlertTriangle className="h-4 w-4 shrink-0" />{a.deliveryError}</p>}
              {a.note && <p className="mt-2 text-xs text-muted">{a.note}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {a.status === "PENDING" && mock && a.deliveryStatus === "MOCK_SENT" && (a.kind === "TRADE" || a.kind === "RESUME_TRADING") && (<>
                  <Button size="sm" variant="up" busy={busy === a.id + "A"} onClick={() => act(a.id + "A", () => api(`/api/approvals/${a.id}/mock-respond`, { method: "POST", body: { decision: "Approve" } }), "Mock human approved.")}><Check className="h-4 w-4" /> Mock approve</Button>
                  <Button size="sm" variant="down" busy={busy === a.id + "R"} onClick={() => act(a.id + "R", () => api(`/api/approvals/${a.id}/mock-respond`, { method: "POST", body: { decision: "Reject" } }), "Mock human rejected.")}><X className="h-4 w-4" /> Mock reject</Button>
                </>)}
                {a.status === "PENDING" && mock && a.deliveryStatus === "MOCK_SENT" && (a.kind === "PRICE_DROP" || a.kind === "MARKET_DATA") && (
                  <Button size="sm" variant="primary" busy={busy === a.id + "K"} onClick={() => act(a.id + "K", () => api(`/api/approvals/${a.id}/mock-respond`, { method: "POST", body: { decision: "Acknowledge" } }), "Mock human acknowledged.")}><Check className="h-4 w-4" /> Mock acknowledge</Button>
                )}
                {failedDelivery(a) && <Button size="sm" variant="warn" busy={busy === a.id + "S"} onClick={() => act(a.id + "S", () => api(`/api/approvals/${a.id}/resend`, { method: "POST" }), "Re-sent to M91.")}><RefreshCcw className="h-4 w-4" /> Retry M91 request</Button>}
                {a.status === "PENDING" && a.orderId && <Button size="sm" busy={busy === a.id + "C"} onClick={() => act(a.id + "C", () => api(`/api/trades/${a.orderId}/cancel`, { method: "POST" }), "Order cancelled.")}>Cancel order</Button>}
                {a.status === "EXPIRED" && a.kind !== "TRADE" && <Button size="sm" busy={busy === a.id + "S"} onClick={() => act(a.id + "S", () => api(`/api/approvals/${a.id}/resend`, { method: "POST" }), "Attention requested again.")}>Request attention again</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Active risk events</CardTitle>
          {data.riskEvents.length === 0 ? <Empty title="No risk events" /> : (
            <ul className="space-y-2 text-sm">{data.riskEvents.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-2 border-b border-line pb-2 last:border-0"><span><StatusBadge s={e.severity} /> {e.description}<br /><span className="text-xs text-muted">{fmtTime(e.createdAt)}</span></span><StatusBadge s={e.status} /></li>))}</ul>
          )}
        </Card>
        <Card>
          <CardTitle>Human response history</CardTitle>
          {history.length === 0 ? <Empty title="No responses yet" hint="Decisions from humans (and expiries) are listed here." /> : (
            <ul className="space-y-2 text-sm">{history.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-2"><span>{a.title}<br /><span className="text-xs text-muted">{a.decision ? `${a.decision} · ` : ""}{fmtTime(a.respondedAt)}</span></span><StatusBadge s={a.status} /></li>))}</ul>
          )}
        </Card>
      </div>

      {data.demoMode && (
        <Card>
          <CardTitle right={<Badge tone="warn">DEMO — protected</Badge>}>Demo scenarios</CardTitle>
          <p className="mb-3 text-sm text-muted">Each scenario runs the real trading, risk and M91 logic{mock ? " (mock M91: nothing is sent externally)" : " and WILL send real M91 attention requests"}.</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.scenarios.map((s) => (
              <div key={s.id} className="flex flex-col justify-between rounded-lg border border-line bg-panel2 p-3">
                <div><p className="font-medium">{s.title}</p><p className="mt-1 text-xs text-muted">{s.description}</p></div>
                <Button className="mt-3" size="sm" variant={s.id === "restore" ? "ghost" : "primary"} busy={busy === s.id}
                  onClick={() => act(s.id, async () => { const r = await api<{ message: string }>("/api/demo/scenario", { method: "POST", body: { scenario: s.id } }); toast(r.message, "info"); })}>
                  <Play className="h-4 w-4" /> Run
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardTitle right={<Clock className="h-4 w-4 text-muted" />}>Audit log</CardTitle>
        {data.activity.length === 0 ? <Empty title="No activity yet" /> : <ul className="max-h-72 space-y-1 overflow-y-auto text-xs">{data.activity.map((l) => <li key={l.id}><span className="text-muted">{fmtTime(l.at)}</span> <span className="font-mono text-accent">{l.eventType}</span> {l.description}</li>)}</ul>}
      </Card>
    </div>
  );
}

const Kv = ({ k, v, mono }: { k: string; v: string; mono?: boolean }) => (
  <div className="min-w-0"><dt className="text-muted">{k}</dt><dd className={cn("truncate", mono && "font-mono")} title={v}>{v}</dd></div>
);
