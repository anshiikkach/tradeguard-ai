"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Activity, BarChart3, Bot, ChevronsLeft, ChevronsRight, History, LayoutDashboard, LineChart, Lock, Menu, PieChart, Settings, ShieldCheck, X } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { formatInr } from "@/lib/money";
import { Badge, Button, cn, inputCls } from "@/components/ui";
import { IndexStrip } from "@/components/layout/index-strip";
import { NotificationBell } from "@/components/layout/notifications";
import { ToastProvider, useToast } from "@/components/ui/toast";
import type { computePortfolio } from "@/services/portfolio";
import type { ActivityLog, ApprovalRequest, Quote, RiskEvent, TradeOrder } from "@/types";

export interface ShellData {
  portfolio: ReturnType<typeof computePortfolio>;
  snapshots: { at: string; value: number }[];
  quotes: Quote[];
  gainers: Quote[];
  losers: Quote[];
  market: { mode: "simulated"; failing: boolean };
  recentTrades: TradeOrder[];
  pendingApprovals: ApprovalRequest[];
  riskEvents: RiskEvent[];
  m91: { mode: "mock" | "real"; configured: boolean; note: string };
  demoMode: boolean;
}
export type { ActivityLog };

const ShellCtx = createContext<{ data?: ShellData; error?: { message: string }; loading: boolean; reload: () => Promise<void> }>({ loading: true, reload: async () => {} });
export const useShell = () => useContext(ShellCtx);

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/markets", label: "Markets", icon: LineChart },
  { href: "/portfolio", label: "Portfolio", icon: PieChart },
  { href: "/ai-assistant", label: "AI Assistant", icon: Bot },
  { href: "/approvals", label: "Risk & Approvals", icon: ShieldCheck },
  { href: "/history", label: "Trade History", icon: History },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings },
];

function Gate({ children }: { children: ReactNode }) {
  const toast = useToast();
  const [auth, setAuth] = useState<{ required: boolean; configured: boolean; authenticated: boolean } | undefined>();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    try {
      setAuth(await api("/api/auth"));
    } catch {
      setAuth({ required: false, configured: false, authenticated: true });
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void check();
    const h = () => void check();
    window.addEventListener("tg:unauthorized", h);
    return () => window.removeEventListener("tg:unauthorized", h);
  }, [check]);

  if (!auth) return <div className="p-8 text-muted">Loading…</div>;
  if (auth.required && !auth.authenticated) {
    return (
      <div className="mx-auto mt-24 max-w-sm rounded-xl border border-line bg-panel p-6">
        <div className="mb-3 flex items-center gap-2 text-lg font-semibold"><Lock className="h-5 w-5 text-warn" /> Owner access required</div>
        {auth.configured ? (
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                await api("/api/auth", { method: "POST", body: { token } });
                await check();
              } catch (err) {
                toast((err as Error).message, "err");
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="text-sm text-muted">This deployment has a private paper-trading wallet. Enter the owner access token.</p>
            <input type="password" autoComplete="current-password" value={token} onChange={(e) => setToken(e.target.value)} className={inputCls} placeholder="Owner access token" />
            <Button variant="primary" busy={busy} className="w-full" type="submit">Unlock</Button>
          </form>
        ) : (
          <p className="text-sm text-muted">Production mode needs <code className="rounded bg-bg px-1">OWNER_ACCESS_TOKEN</code> to be set before the app can be used.</p>
        )}
      </div>
    );
  }
  return <>{children}</>;
}

function Inner({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const { data, reload } = useShell();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem("tg:collapsed") === "1");
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobile(false);
  }, [path]);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem("tg:collapsed", c ? "0" : "1");
      return !c;
    });
  };
  const pending = data?.pendingApprovals.length ?? 0;

  return (
    <div className="flex min-h-screen">
      {mobile && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setMobile(false)} />}
      <aside className={cn("fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-panel transition-all lg:sticky lg:top-0 lg:h-screen", collapsed ? "lg:w-16" : "lg:w-60", mobile ? "w-60 translate-x-0" : "-translate-x-full lg:translate-x-0")}>
        <div className="flex h-14 items-center gap-2 border-b border-line px-4">
          <ShieldCheck className="h-6 w-6 shrink-0 text-accent" />
          {(!collapsed || mobile) && (
            <div className="leading-tight">
              <p className="text-sm font-bold">TradeGuard AI</p>
              <p className="text-[10px] text-muted">Powered by M91</p>
            </div>
          )}
          <button className="ml-auto lg:hidden" onClick={() => setMobile(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
        </div>
        <nav className="flex-1 space-y-1 p-2">
          {NAV.map((n) => {
            const active = path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} title={n.label} className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition", active ? "bg-accent/15 text-accent" : "text-muted hover:bg-panel2 hover:text-fg")}>
                <n.icon className="h-5 w-5 shrink-0" />
                {(!collapsed || mobile) && <span className="flex-1">{n.label}</span>}
                {n.href === "/approvals" && pending > 0 && (!collapsed || mobile) && <Badge tone="warn">{pending}</Badge>}
              </Link>
            );
          })}
        </nav>
        <button onClick={toggle} className="hidden items-center gap-2 border-t border-line p-4 text-xs text-muted hover:text-fg lg:flex" aria-label="Collapse sidebar">
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur">
          <button className="lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <Badge tone="warn">PAPER TRADING</Badge>
          <Badge tone="muted" className="max-sm:hidden">Simulated prices</Badge>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {data?.portfolio.tradingPaused && <Badge tone="down">Trading paused</Badge>}
            {data && (
              <Link href="/approvals" title={data.m91.note}>
                <Badge tone={data.m91.mode === "real" ? (data.m91.configured ? "up" : "down") : "accent"}>
                  <Activity className="h-3 w-3" /> M91 {data.m91.mode === "real" ? "real" : "mock"}
                </Badge>
              </Link>
            )}
            <NotificationBell />
            <div className="text-right leading-tight">
              <p className="text-[10px] text-muted uppercase">Virtual balance</p>
              <p className="font-semibold tabular-nums">{data ? formatInr(data.portfolio.cash) : "—"}</p>
            </div>
            <button onClick={() => void reload()} className="hidden text-xs text-muted hover:text-fg sm:block" aria-label="Refresh data">Refresh</button>
          </div>
        </header>
        <IndexStrip />
        <main className="fade-in mx-auto max-w-7xl p-4 sm:p-6">{children}</main>
        <footer className="mx-auto max-w-7xl px-6 pb-6 text-xs text-muted">Paper trading with virtual money and simulated prices. Not financial advice. AI trades smarter. Humans stay in control.</footer>
      </div>
    </div>
  );
}

function ShellData({ children }: { children: ReactNode }) {
  const { data, error, loading, reload } = useApi<ShellData>("/api/dashboard", { interval: 15000 });
  return <ShellCtx.Provider value={{ data, error, loading, reload: async () => reload() }}><Inner>{children}</Inner></ShellCtx.Provider>;
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <Gate>
        <ShellData>{children}</ShellData>
      </Gate>
    </ToastProvider>
  );
}
