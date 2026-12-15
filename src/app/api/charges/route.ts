import { z } from "zod";
import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { estimateCharges } from "@/services/charges";

export const dynamic = "force-dynamic";

const Q = z.object({ type: z.enum(["BUY", "SELL"]), value: z.coerce.number().int().min(0).max(1_000_000_000_00) });

export const GET = route({}, async (req) => {
  const sp = new URL(req.url).searchParams;
  const q = Q.parse({ type: sp.get("type"), value: sp.get("value") });
  return { applied: repo.settings().chargesEnabled, ...estimateCharges(q.type, q.value) };
});
