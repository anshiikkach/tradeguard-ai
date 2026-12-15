"use client";
import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Database, Sparkles, Activity, LineChart } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { Badge, Button, Card, CardTitle, Dialog, ErrorState, Skeleton, inputCls } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { useShell } from "@/components/layout/app-shell";
import type { Settings } from "@/types";

interface View {
  settings: Settings;
  integrations: {
    database: { kind: string; persistent: boolean; label: string };
    gemini: { configured: boolean; mode: string; model: string };
    m91: { mode: string; configured: boolean; note: string };
    market: { mode: string; failing: boolean };
    demoMode: boolean;
    ownerProtected: boolean;
  };
}

export default function SettingsPage() {
  const toast = useToast();
  const { reload: reloadShell } = useShell();
  const { data, error, loading, reload } = useApi<View>("/api/settings");
  const [f, setF] = useState<Record<string, string>>({});
  const [monitor, setMonitor] = useState(true);
  const [manualApproval, setManualApproval] = useState(false);
  const [charges, setCharges] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reset, setReset] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setF({
      highValueThreshold: String(s.highValueThreshold / 100), aiTradeThreshold: String(s.aiTradeThreshold / 100), dailyLossPct: String(s.dailyLossPct),
      priceDropPct: String(s.priceDropPct), concentrationPct: String(s.concentrationPct), approvalTimeoutMin: String(s.approvalTimeoutMin), priceMoveTolerancePct: String(s.priceMoveTolerancePct),
    });
    setMonitor(s.monitorEnabled);
    setManualApproval(s.manualApproval);
    setCharges(s.chargesEnabled);
  }, [data]);

  if (error && !data) return <ErrorState message={error.message} onRetry={() => void reload()} />;
  if (loading || !data) return <Skeleton className="h-96" />;
  const i = data.integrations;

  async function save() {
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", body: {
        highValueThreshold: Math.round(Number(f.highValueThreshold) * 100), aiTradeThreshold: Math.round(Number(f.aiTradeThreshold) * 100),
        dailyLossPct: Number(f.dailyLossPct), priceDropPct: Number(f.priceDropPct), concentrationPct: Number(f.concentrationPct),
        approvalTimeoutMin: Number(f.approvalTimeoutMin), priceMoveTolerancePct: Number(f.priceMoveTolerancePct), monitorEnabled: monitor, manualApproval: manualApproval, chargesEnabled: charges } });
      toast("Settings saved.", "ok");
      await reload();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setSaving(false);
    }
  }
  const field = (k: string, label: string, unit: string, hint?: string) => (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      <div className="mt-1 flex items-center gap-2"><input inputMode="decimal" value={f[k] ?? ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={inputCls} /><span className="w-10 text-xs text-muted">{unit}</span></div>
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
  const row = (icon: React.ReactNode, name: string, ok: boolean, label: string, extra?: React.ReactNode) => (
    <li className="flex items-start gap-3 border-b border-line py-3 last:border-0">
      <span className="mt-0.5 text-muted">{icon}</span>
      <div className="min-w-0 flex-1"><p className="font-medium">{name}</p><p className="text-sm text-muted">{label}</p>{extra}</div>
      {ok ? <CheckCircle2 className="h-5 w-5 text-up" /> : <CircleAlert className="h-5 w-5 text-warn" />}
    </li>
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Settings</h1>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Risk rules</CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("highValueThreshold", "High-value trade threshold", "INR", "Above this, human approval is required.")}
            {field("aiTradeThreshold", "AI trade limit", "INR", "AI-generated trades above this need approval.")}
            {field("dailyLossPct", "Daily portfolio loss threshold", "%", "Pauses trading and asks a human.")}
            {field("priceDropPct", "Sudden stock price drop", "%", "Versus previous close, for held stocks.")}
            {field("concentrationPct", "Portfolio concentration", "%", "Max share of portfolio in one stock.")}
            {field("approvalTimeoutMin", "Approval timeout", "min", "Unanswered requests expire; never auto-approved.")}
            {field("priceMoveTolerancePct", "Price move tolerance", "%", "Bigger moves void an approval.")}
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={monitor} onChange={(e) => setMonitor(e.target.checked)} /> Risk monitoring enabled (runs whenever the app handles requests)</label>
          <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={manualApproval} onChange={(e) => setManualApproval(e.target.checked)} /> <span>Require M91 approval for <b>manual</b> trades (high-value and concentration) <span className="block text-xs text-muted">Off (default): trades you place in the order panel execute instantly with no M91 alert, like a normal trading site. Funds, holdings, pause and stale-data checks always apply. AI trades, loss pauses and other risk events still use M91.</span></span></label>
          <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={charges} onChange={(e) => setCharges(e.target.checked)} /> <span>Apply simulated trading charges <span className="block text-xs text-muted">Brokerage (0.03%, max ₹20), STT, GST, exchange, SEBI and stamp duty are deducted from each executed trade, like a real broker. Off by default; the order panel always shows the estimate. Approximate, educational rates.</span></span></label>
          <Button className="mt-4" variant="primary" busy={saving} onClick={save}>Save settings</Button>
        </Card>

        <Card>
          <CardTitle>Integrations</CardTitle>
          <ul>
            {row(<Database className="h-5 w-5" />, "Database", i.database.persistent, i.database.label, !i.database.persistent && <p className="mt-1 text-xs text-warn">Set DATA_DIR to persist data across restarts.</p>)}
            {row(<Sparkles className="h-5 w-5" />, "Gemini", i.gemini.configured, i.gemini.configured ? `Configured (${i.gemini.model})` : "Not configured: deterministic demo assistant is used")}
            {row(<Activity className="h-5 w-5" />, "M91", i.m91.configured, `${i.m91.mode.toUpperCase()} mode. ${i.m91.note}`,
              i.m91.mode === "real" && <Button size="sm" className="mt-2" busy={checking} onClick={async () => { setChecking(true); try { const r = await api<{ ok: boolean; channel?: string; error?: string }>("/api/m91/check", { method: "POST" }); toast(r.ok ? `M91 link OK${r.channel ? ` (channel: ${r.channel})` : ""}. No alert was raised.` : `M91 check failed: ${r.error}`, r.ok ? "ok" : "err"); } finally { setChecking(false); } }}>Test connection (raises no alert)</Button>)}
            {row(<LineChart className="h-5 w-5" />, "Market data", !i.market.failing, `Mode: ${i.market.mode} (seeded, not live exchange data)${i.market.failing ? " — currently FAILING (demo)" : ""}`)}
          </ul>
          <p className="mt-3 text-xs text-muted">API keys and the M91 send link live only in server environment variables and are never shown here. Owner protection: {i.ownerProtected ? "on" : "off (local development)"}.</p>
        </Card>
      </div>

      {i.demoMode && (
        <Card className="border-down/30">
          <CardTitle right={<Badge tone="down">Danger zone</Badge>}>Reset demo data</CardTitle>
          <p className="text-sm text-muted">Deletes all orders, approvals, holdings and risk events and restores INR 10,00,000 of virtual cash.</p>
          <Button className="mt-3" variant="down" onClick={() => setReset(true)}>Reset demo data…</Button>
        </Card>
      )}
      <Dialog open={reset} onClose={() => setReset(false)} title="Reset all demo data?"
        footer={<><Button onClick={() => setReset(false)}>Cancel</Button><Button variant="down" onClick={async () => { try { await api("/api/demo/reset", { method: "POST", body: { confirm: "RESET" } }); toast("Demo data reset.", "ok"); await reload(); await reloadShell(); } catch (e) { toast((e as Error).message, "err"); } setReset(false); }}>Yes, reset everything</Button></>}>
        This cannot be undone. Pending approvals are discarded and the wallet is restored.
      </Dialog>
    </div>
  );
}
