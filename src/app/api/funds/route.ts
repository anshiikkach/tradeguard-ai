import { z } from "zod";
import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { moveFunds } from "@/services/funds";

export const dynamic = "force-dynamic";

const Body = z.object({ type: z.enum(["DEPOSIT", "WITHDRAW"]), amount: z.number().int().positive() }).strict(); // paise

export const GET = route({}, async () => ({ balance: repo.wallet().availableBalance, history: repo.fundTxs().slice(0, 50) }));
export const POST = route({ rate: 20 }, async (req) => {
  const b = Body.parse(await req.json());
  const tx = moveFunds(b.type, b.amount);
  return { tx, balance: tx.balanceAfter };
});
