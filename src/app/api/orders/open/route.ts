import { z } from "zod";
import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { createConditionalOrder } from "@/services/conditional";
import { runMaintenance } from "@/services/monitor";
import { getQuote } from "@/services/market";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    symbol: z.string().max(20),
    side: z.enum(["BUY", "SELL"]),
    orderType: z.enum(["LIMIT", "STOP_LOSS"]),
    triggerPrice: z.number().int().positive(), // paise
    quantity: z.number().int().positive().max(1_000_000),
  })
  .strict();

export const GET = route({}, async () => {
  await runMaintenance();
  return { orders: repo.conditionalOrders().map((o) => ({ ...o, currentPrice: getQuote(o.symbol).price })) };
});

export const POST = route({ rate: 30 }, async (req) => ({ order: createConditionalOrder(Body.parse(await req.json())) }));
