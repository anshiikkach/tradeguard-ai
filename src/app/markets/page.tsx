"use client";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpDown, Bell, Search, Star } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { formatInr } from "@/lib/money";
import { Badge, Button, Card, CardTitle, Dialog, Empty, ErrorState, Skeleton, Stat, inputCls, cn } from "@/components/ui";
import { AlertForm } from "@/components/trading/alert-form";
import { CandleChart, ValueChart } from "@/components/charts/charts";
import { fmtLevel, type IndexView } from "@/components/layout/index-strip";
import { Change } from "@/components/trading/bits";
import { TradePanel } from "@/components/trading/trade-panel";
import { useToast } from "@/components/ui/toast";
import { useShell } from "@/components/layout/app-shell";
import type { Candle, Quote } from "@/types";

type Sort = "symbol" | "price" | "changePct";

function List() {
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ quotes: (Quote & { high6m: number; low6m: number })[]; watchlist: string[]; status: { failing: boolean }; index: { name: string; changePct: number; advancers: number; decliners: number }; gainers: Quote[]; losers: Quote[] }>("/api/market");
  const idx = useApi<{ indices: IndexView[] }>("/api/indices", { interval: 30000 }).data?.indices;
  const [idxId, setIdxId] = useState("NIFTY50");
  const [search, setSearch] = useState("");
  const [onlyWatch, setOnlyWatch] = useState(false);
  const [sort, setSort] = useState<{ key: Sort; dir: 1 | -1 }>({ key: "symbol", dir: 1 });

  const rows = useMemo(() => {
    if (!data) return [];
    const s = search.trim().toLowerCase();
    return data.quotes
      .filter((q) => (!s || q.symbol.toLowerCase().includes(s) || q.name.toLowerCase().includes(s)) && (!onlyWatch || data.watchlist.includes(q.symbol)))
      .sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * sort.dir);
  }, [data, search, onlyWatch, sort]);

  async function toggleWatch(sym: string) {
    if (!data) return;
    const next = data.watchlist.includes(sym) ? data.watchlist.filter((x) => x !== sym) : [...data.watchlist, sym];
    try {
      await api("/api/settings", { method: "PUT", body: { watchlist: next } });
      await reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  const th = (label: string, key: Sort, right = true) => (
    <th className={cn("px-3 py-2 font-medium", right && "text-right")}>
      <button className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}>{label}<ArrowUpDown className="h-3 w-3" /></button>
    </th>
  );

  if (error && !data) return <ErrorState message={error.message} onRetry={() => void reload()} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Markets</h1>
        <Badge tone="accent">Simulated prices — not live exchange data</Badge>
      </div>
      {data && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Card><p className="text-xs text-muted uppercase">Market breadth</p><p className="mt-1 text-lg font-semibold"><span className="text-up">{data.index.advancers} up</span> · <span className="text-down">{data.index.decliners} down</span></p></Card>
          <Card><p className="text-xs text-muted uppercase">Top gainers</p><div className="mt-1 space-y-0.5 text-sm">{data.gainers.map((g) => <Link key={g.symbol} href={`/markets?symbol=${g.symbol}`} className="flex justify-between hover:underline"><b>{g.symbol}</b><span className="text-up tabular-nums">{g.changePct > 0 ? "+" : ""}{g.changePct.toFixed(2)}%</span></Link>)}</div></Card>
          <Card><p className="text-xs text-muted uppercase">Top losers</p><div className="mt-1 space-y-0.5 text-sm">{data.losers.map((g) => <Link key={g.symbol} href={`/markets?symbol=${g.symbol}`} className="flex justify-between hover:underline"><b>{g.symbol}</b><span className="text-down tabular-nums">{g.changePct.toFixed(2)}%</span></Link>)}</div></Card>
        </div>
      )}
      {idx && (
        <Card>
          <CardTitle right={<Badge tone="accent">Simulated indices</Badge>}>Indices</CardTitle>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {idx.map((i) => (
              <button key={i.id} onClick={() => setIdxId(i.id)} className={cn("rounded-lg border p-3 text-left", idxId === i.id ? "border-accent bg-accent/10" : "border-line hover:bg-panel2")}>
                <p className="text-xs text-muted">{i.name}</p>
                <p className="text-lg font-semibold tabular-nums">{fmtLevel(i.level)}</p>
                <p className={cn("text-xs tabular-nums", i.change >= 0 ? "text-up" : "text-down")}>{i.change >= 0 ? "+" : ""}{fmtLevel(i.change)} ({i.changePct >= 0 ? "+" : ""}{i.changePct.toFixed(2)}%)</p>
              </button>
            ))}
          </div>
          <div className="mt-3"><ValueChart points={idx.find((i) => i.id === idxId)?.series ?? idx[0].series} height={180} /></div>
          <p className="mt-1 text-[11px] text-muted">Built from this app&apos;s simulated stocks (equal-weighted). Not the real NSE/BSE indices; 90-day view.</p>
        </Card>
      )}
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <div className="relative min-w-52 flex-1">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search company or symbol" className={cn(inputCls, "pl-9")} aria-label="Search stocks" />
          </div>
          <Button variant={onlyWatch ? "warn" : "ghost"} onClick={() => setOnlyWatch((v) => !v)}><Star className="h-4 w-4" /> Watchlist</Button>
        </div>
        {loading || !data ? <Skeleton className="h-60" /> : rows.length === 0 ? <Empty title="No stocks match" hint={onlyWatch ? "Your watchlist is empty. Star a stock to add it." : "Try a different search."} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted uppercase"><tr>
                <th className="w-8" />{th("Company", "symbol", false)}{th("Price", "price")}<th className="px-3 py-2 text-right font-medium">Change</th>{th("% Change", "changePct")}<th className="px-3 py-2 text-right font-medium">Trade</th>
              </tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((q) => (
                  <tr key={q.symbol} className="hover:bg-panel2/60">
                    <td className="pl-2"><button aria-label={`Toggle watchlist for ${q.symbol}`} onClick={() => void toggleWatch(q.symbol)}><Star className={cn("h-4 w-4", data.watchlist.includes(q.symbol) ? "fill-warn text-warn" : "text-muted")} /></button></td>
                    <td className="px-3 py-2"><Link href={`/markets?symbol=${q.symbol}`} className="font-semibold text-accent hover:underline">{q.symbol}</Link><p className="text-xs text-muted">{q.name}</p></td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatInr(q.price)}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", q.change >= 0 ? "text-up" : "text-down")}>{formatInr(q.change, { sign: true })}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", q.change >= 0 ? "text-up" : "text-down")}>{q.changePct > 0 ? "+" : ""}{q.changePct.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Button size="sm" variant="up" onClick={() => router.push(`/markets?symbol=${q.symbol}&type=BUY`)}>Buy</Button>{" "}
                      <Button size="sm" variant="down" onClick={() => router.push(`/markets?symbol=${q.symbol}&type=SELL`)}>Sell</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Detail({ symbol, type }: { symbol: string; type: "BUY" | "SELL" }) {
  const [days, setDays] = useState(90);
  const { data, error, reload } = useApi<{ quote: Quote; candles: Candle[]; high6m: number; low6m: number }>(`/api/market/${symbol}?days=${days}`);
  const [alertOpen, setAlertOpen] = useState(false);
  const { data: shell, reload: reloadShell } = useShell();
  const holding = shell?.portfolio.holdings.find((h) => h.symbol === symbol);
  if (error) return <div className="space-y-3"><Link href="/markets" className="inline-flex items-center gap-1 text-sm text-accent"><ArrowLeft className="h-4 w-4" /> Markets</Link><ErrorState message={error.message} onRetry={() => void reload()} /></div>;
  if (!data) return <Skeleton className="h-96" />;
  const q = data.quote;
  const limit = 30;
  return (
    <div className="space-y-4">
      <Dialog open={alertOpen} onClose={() => setAlertOpen(false)} title={`Price alert for ${q.symbol}`}>
        <AlertForm symbol={q.symbol} currentPrice={q.price} defaultSide="BUY" onCreated={() => setAlertOpen(false)} />
      </Dialog>
      <Link href="/markets" className="inline-flex items-center gap-1 text-sm text-accent"><ArrowLeft className="h-4 w-4" /> Markets</Link>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div><h1 className="text-2xl font-bold">{q.symbol} <span className="text-base font-normal text-muted">{q.name}</span></h1><Badge tone="accent">Simulated price</Badge> {q.stale && <Badge tone="down">Data stale</Badge>} <Button size="sm" className="ml-1" onClick={() => setAlertOpen(true)}><Bell className="h-3.5 w-3.5" /> Set alert</Button></div>
        <div className="text-right"><p className="text-3xl font-semibold tabular-nums">{formatInr(q.price)}</p><Change change={q.change} pct={q.changePct} /></div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardTitle right={<div className="flex gap-1">{[30, 90, 180].map((d) => <Button key={d} size="sm" variant={days === d ? "primary" : "ghost"} onClick={() => setDays(d)}>{d}D</Button>)}</div>}>Price history</CardTitle>
            <CandleChart candles={data.candles} />
          </Card>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            <Stat label="Open" value={formatInr(q.open)} />
            <Stat label="High" value={formatInr(q.high)} />
            <Stat label="Low" value={formatInr(q.low)} />
            <Stat label="Close (current)" value={formatInr(q.price)} />
            <Stat label="Prev close" value={formatInr(q.prevClose)} />
            <Stat label="6M high" value={formatInr(data.high6m)} />
            <Stat label="6M low" value={formatInr(data.low6m)} />
          </div>
        </div>
        <div className="space-y-4">
          <TradePanel key={`${symbol}-${type}`} quote={q} initialType={type} heldQty={holding?.quantity ?? 0} onDone={() => { void reload(); void reloadShell(); }} />
          <Card>
            <CardTitle>Risk information</CardTitle>
            <ul className="space-y-1.5 text-sm text-muted">
              <li>Your position: <b className="text-fg">{holding ? `${holding.quantity} shares · ${holding.allocationPct.toFixed(1)}% of portfolio` : "none"}</b></li>
              <li>Concentration limit: <b className="text-fg">{limit}%</b> of portfolio value per stock (default).</li>
              <li>Manual trades execute instantly. Big or concentrated buys show a heads-up, not a block.</li>
              <li>Today&apos;s move: <b className="text-fg">{q.changePct.toFixed(2)}%</b>. A held stock down 5%+ raises a risk event.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Page() {
  const sp = useSearchParams();
  const symbol = sp.get("symbol")?.toUpperCase();
  const type = sp.get("type") === "SELL" ? "SELL" : "BUY";
  return symbol ? <Detail symbol={symbol} type={type} /> : <List />;
}

export default function MarketsPage() {
  return <Suspense fallback={<Skeleton className="h-96" />}><Page /></Suspense>;
}
