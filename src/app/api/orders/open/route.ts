import { z } from "zod";
import { route } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { repo } from "@/services/database";
import { createConditionalOrder } from "@/services/conditional";
import { runMaintenance } from "@/services/monitor";
import { getQuote } from "@/services/market";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    symbol: z.string().max(20),
    side: z.enum(["BUY", "SELL"]),
    orderType: z.enum(["LIMIT", "STOP_LOSS", "TRAILING_STOP"]),
    triggerPrice: z.number().int().positive().optional(), // paise (not used for trailing stops)
    trailPct: z.number().min(0.5).max(50).optional(),
    quantity: z.number().int().positive().max(1_000_000),
  })
  .strict();

export const GET = route({}, async () => {
  await runMaintenance();
  return { orders: repo.conditionalOrders().map((o) => ({ ...o, currentPrice: getQuote(o.symbol).price })) };
});

export const POST = route({ rate: 30 }, async (req) => {
  const b = Body.parse(await req.json());
  if (b.orderType !== "TRAILING_STOP" && !b.triggerPrice) throw new AppError("INVALID_PRICE", "Trigger price is required.", 422);
  if (b.orderType === "TRAILING_STOP" && !b.trailPct) throw new AppError("INVALID_TRAIL", "Trail percent is required.", 422);
  return { order: createConditionalOrder({ ...b, triggerPrice: b.triggerPrice ?? 0 }) };
});
