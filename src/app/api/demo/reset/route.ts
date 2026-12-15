import { z } from "zod";
import { route } from "@/lib/api";
import { resetData } from "@/services/database";

export const dynamic = "force-dynamic";

const Body = z.object({ confirm: z.literal("RESET") }).strict();

export const POST = route({ demo: true, rate: 5 }, async (req) => {
  Body.parse(await req.json());
  resetData();
  return { reset: true };
});
