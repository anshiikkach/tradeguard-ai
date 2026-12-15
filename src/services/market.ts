/** Simulated, seeded market data. NOT live exchange prices. Same source feeds charts, portfolio, trading and AI. */
import { STOCKS, stockDef } from "@/config/stocks";
import { AppError } from "@/lib/errors";
import { hashString, mulberry32, nowIso } from "@/lib/util";
import { repo } from "@/services/database";
import type { Candle, Paise, Quote } from "@/types";

const DAYS = 180;
const cache = new Map<string, Candle[]>();

interface MarketMeta {
  /** price multiplier applied to the latest close (scenario shocks) */
  shock: Record<string, number>;
  failure: boolean;
  failureAt?: string;
}
const meta = (): MarketMeta => repo.meta<MarketMeta>("market") ?? { shock: {}, failure: false };

function businessDays(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  while (out.length < n) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out.reverse();
}

function baseCandles(symbol: string): Candle[] {
  const dates = businessDays(DAYS);
  const key = `${symbol}:${dates[dates.length - 1]}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const def = stockDef(symbol);
  if (!def) throw new AppError("UNKNOWN_SYMBOL", `Unknown stock symbol: ${symbol}`, 404);
  const rnd = mulberry32(hashString(symbol));
  const raw: number[] = [100];
  for (let i = 1; i < DAYS; i++) raw.push(raw[i - 1] * (1 + (rnd() - 0.48) * 0.028));
  const scale = def.base / raw[DAYS - 1];
  const closes = raw.map((r) => Math.round(r * scale * 100));
  const candles: Candle[] = dates.map((time, i) => {
    const prev = i === 0 ? closes[0] : closes[i - 1];
    const open = Math.round(prev * (1 + (rnd() - 0.5) * 0.008));
    const close = closes[i];
    const high = Math.round(Math.max(open, close) * (1 + rnd() * 0.007));
    const low = Math.round(Math.min(open, close) * (1 - rnd() * 0.007));
    return { time, open, high, low, close };
  });
  cache.set(key, candles);
  return candles;
}

function applyShock(candles: Candle[], symbol: string): Candle[] {
  const m = meta().shock[symbol];
  if (!m || m === 1) return candles;
  const last = { ...candles[candles.length - 1] };
  last.close = Math.round(last.close * m);
  last.high = Math.max(last.high, last.open, last.close);
  last.low = Math.min(last.low, last.close);
  return [...candles.slice(0, -1), last];
}

export function getCandles(symbol: string, days = 90): Candle[] {
  return applyShock(baseCandles(symbol), symbol).slice(-days);
}

export function getQuote(symbol: string): Quote {
  const def = stockDef(symbol);
  if (!def) throw new AppError("UNKNOWN_SYMBOL", `Unknown stock symbol: ${symbol}`, 404);
  const c = applyShock(baseCandles(symbol), symbol);
  const last = c[c.length - 1];
  const prev = c[c.length - 2];
  const m = meta();
  return {
    symbol,
    name: def.name,
    price: last.close,
    prevClose: prev.close,
    open: last.open,
    high: last.high,
    low: last.low,
    change: last.close - prev.close,
    changePct: ((last.close - prev.close) / prev.close) * 100,
    asOf: m.failure ? (m.failureAt ?? nowIso()) : nowIso(),
    stale: m.failure,
    simulated: true,
  };
}

export const getQuotes = (): Quote[] => STOCKS.map((s) => getQuote(s.symbol));

export function getMovers(limit = 3) {
  const q = getQuotes().sort((a, b) => b.changePct - a.changePct);
  return { gainers: q.slice(0, limit), losers: [...q].reverse().slice(0, limit) };
}

/** Throws when data is stale/unavailable; trades must call this before pricing. */
export function requireFreshQuote(symbol: string): Quote {
  const q = getQuote(symbol);
  if (q.stale) throw new AppError("MARKET_DATA_UNAVAILABLE", "Market data is unavailable or stale. Trading is blocked until it recovers.", 503);
  return q;
}

export const isMarketFailing = () => meta().failure;

export function setShock(symbol: string, multiplier: number) {
  const m = meta();
  m.shock[symbol] = multiplier;
  repo.setMeta("market", m);
}

export function setMarketFailure(failure: boolean) {
  const m = meta();
  m.failure = failure;
  m.failureAt = failure ? nowIso() : undefined;
  repo.setMeta("market", m);
}

export function clearShocks() {
  const m = meta();
  m.shock = {};
  repo.setMeta("market", m);
}

export const marketStatus = () => ({ mode: "simulated" as const, failing: meta().failure, shocks: meta().shock });
export type { Paise };
