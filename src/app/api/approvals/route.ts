import { route } from "@/lib/api";
import { appEnv } from "@/config/env";
import { repo } from "@/services/database";
import { m91Status } from "@/services/m91";
import { marketStatus } from "@/services/market";
import { runMaintenance } from "@/services/monitor";
import { SCENARIOS } from "@/services/scenarios";

export const dynamic = "force-dynamic";

export const GET = route({}, async () => {
  await runMaintenance();
  const w = repo.wallet();
  const orders = new Map(repo.orders().map((o) => [o.id, o]));
  return {
    approvals: repo.approvals().map((a) => ({ ...a, orderStatus: a.orderId ? orders.get(a.orderId)?.status : undefined })),
    riskEvents: repo.riskEvents(),
    activity: repo.activity().slice(0, 40),
    m91: m91Status(),
    market: marketStatus(),
    tradingPaused: w.tradingPaused,
    pauseReason: w.pauseReason,
    demoMode: appEnv().demoMode,
    scenarios: SCENARIOS,
  };
});
