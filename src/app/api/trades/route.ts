import { z } from "zod";
import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { runMaintenance } from "@/services/monitor";
import { placeOrder } from "@/services/trading";
import { runMonitor } from "@/services/monitor";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    symbol: z.string().max(20).optional(),
    type: z.enum(["BUY", "SELL"]).optional(),
    quantity: z.number().optional(),
    proposalId: z.string().max(60).optional(),
    idempotencyKey: z.string().min(8).max(100).optional(),
  })
  .strict();

export const GET = route({}, async () => {
  await runMaintenance();
  const approvals = Object.fromEntries(repo.approvals().map((a) => [a.id, { status: a.status, m91Ref: a.m91Ref, deliveryStatus: a.deliveryStatus }]));
  return { orders: repo.orders(), approvals };
});

export const POST = route({ rate: 30 }, async (req) => {
  const body = Body.parse(await req.json());
  await runMaintenance();
  const r = await placeOrder({ ...body, source: "MANUAL" });
  await runMonitor();
  return r;
});
