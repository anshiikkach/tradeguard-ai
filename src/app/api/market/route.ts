import { route } from "@/lib/api";
import { getCandles, getMovers, getQuotes, marketStatus } from "@/services/market";
import { repo } from "@/services/database";

export const dynamic = "force-dynamic";

export const GET = route({ auth: "public" }, async () => {
  const quotes = getQuotes().map((q) => {
    const c = getCandles(q.symbol, 180);
    return { ...q, high6m: Math.max(...c.map((x) => x.high)), low6m: Math.min(...c.map((x) => x.low)) };
  });
  // Simulated "TG-10" index: equal-weighted average move of the 10 simulated stocks.
  const index = { name: "TG-10 (simulated)", changePct: quotes.reduce((s, q) => s + q.changePct, 0) / quotes.length, advancers: quotes.filter((q) => q.change > 0).length, decliners: quotes.filter((q) => q.change < 0).length };
  return { quotes, index, ...getMovers(3), status: marketStatus(), watchlist: repo.settings().watchlist, label: "Simulated prices, not live exchange data" };
});
