import { route } from "@/lib/api";
import { getCandles, getQuote } from "@/services/market";

export const dynamic = "force-dynamic";

export const GET = route<{ symbol: string }>({ auth: "public" }, async (req, { symbol }) => {
  const days = Math.min(180, Math.max(5, Number(new URL(req.url).searchParams.get("days") ?? 90) || 90));
  const s = symbol.toUpperCase();
  return { quote: getQuote(s), candles: getCandles(s, days) };
});
