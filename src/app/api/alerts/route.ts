import { z } from "zod";
import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { createPriceAlert } from "@/services/alerts";
import { runMaintenance } from "@/services/monitor";
import { getQuote } from "@/services/market";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    symbol: z.string().max(20).transform((s) => s.toUpperCase()),
    direction: z.enum(["BELOW", "ABOVE"]),
    targetPrice: z.number().int().positive(), // paise
    side: z.enum(["BUY", "SELL"]),
    quantity: z.number().int().positive().optional(),
  })
  .strict();

export const GET = route({}, async () => {
  await runMaintenance();
  return { alerts: repo.priceAlerts().map((a) => ({ ...a, currentPrice: getQuote(a.symbol).price })) };
});

export const POST = route({ rate: 30 }, async (req) => {
  const alert = createPriceAlert(Body.parse(await req.json()));
  return { alert };
});
