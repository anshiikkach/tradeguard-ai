import { z } from "zod";
import { route } from "@/lib/api";
import { createOcoOrder } from "@/services/conditional";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    symbol: z.string().max(20),
    quantity: z.number().int().positive().max(1_000_000),
    targetPrice: z.number().int().positive(), // paise
    stopPrice: z.number().int().positive(), // paise
  })
  .strict();

export const POST = route({ rate: 30 }, async (req) => ({ orders: createOcoOrder(Body.parse(await req.json())) }));
