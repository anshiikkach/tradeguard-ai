import path from "node:path";
import { z } from "zod";
import { route } from "@/lib/api";
import { appEnv } from "@/config/env";
import { SYMBOLS } from "@/config/stocks";
import { getStore, repo } from "@/services/database";
import { geminiStatus } from "@/services/ai";
import { m91Status } from "@/services/m91";
import { marketStatus } from "@/services/market";

export const dynamic = "force-dynamic";

const Body = z
  .object({
    highValueThreshold: z.number().int().min(100_00).max(100_000_000_00),
    aiTradeThreshold: z.number().int().min(100_00).max(100_000_000_00),
    dailyLossPct: z.number().min(0.5).max(50),
    priceDropPct: z.number().min(0.5).max(50),
    concentrationPct: z.number().min(5).max(100),
    approvalTimeoutMin: z.number().int().min(1).max(1440),
    priceMoveTolerancePct: z.number().min(0.1).max(20),
    monitorEnabled: z.boolean(),
    manualApproval: z.boolean(),
    chargesEnabled: z.boolean(),
    watchlist: z.array(z.enum(SYMBOLS as [string, ...string[]])).max(10),
  })
  .partial()
  .strict();

function view() {
  const env = appEnv();
  const store = getStore();
  return {
    settings: repo.settings(),
    integrations: {
      database: {
        kind: store.kind,
        persistent: store.kind === "sqlite",
        label: store.kind === "sqlite" ? `SQLite file under DATA_DIR (${path.basename(store.location)})` : "In-memory (temporary, non-persistent demo mode)",
      },
      gemini: geminiStatus(),
      m91: m91Status(),
      market: { mode: "simulated", failing: marketStatus().failing },
      demoMode: env.demoMode,
      ownerProtected: !!env.ownerToken,
    },
  };
}

export const GET = route({}, async () => view());

export const PUT = route({ rate: 20 }, async (req) => {
  const patch = Body.parse(await req.json());
  repo.saveSettings({ ...repo.settings(), ...patch });
  repo.log("SETTINGS_UPDATED", `Settings updated: ${Object.keys(patch).join(", ")}`);
  return view();
});
