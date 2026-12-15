import { route } from "@/lib/api";
import { getCandles, getQuote } from "@/services/market";

export const dynamic = "force-dynamic";

export const GET = route<{ symbol: string }>({ auth: "public" }, async (req, { symbol }) => {
  const days = Math.min(180, Math.max(5, Number(new URL(req.url).searchParams.get("days") ?? 90) || 90));
  const s = symbol.toUpperCase();
  const all = getCandles(s, 180);
  return { quote: getQuote(s), candles: getCandles(s, days), high6m: Math.max(...all.map((c) => c.high)), low6m: Math.min(...all.map((c) => c.low)) };
});
