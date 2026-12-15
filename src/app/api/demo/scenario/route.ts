import { z } from "zod";
import { route } from "@/lib/api";
import { runScenario } from "@/services/scenarios";

export const dynamic = "force-dynamic";

const Body = z.object({ scenario: z.string().max(60) }).strict();

export const POST = route({ demo: true, rate: 20 }, async (req) => runScenario(Body.parse(await req.json()).scenario));
