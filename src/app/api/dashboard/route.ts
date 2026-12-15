import { route } from "@/lib/api";
import { appEnv } from "@/config/env";
import { repo } from "@/services/database";
import { getMovers, getQuotes, marketStatus } from "@/services/market";
import { m91Status } from "@/services/m91";
import { runMaintenance } from "@/services/monitor";
import { computePortfolio, recordSnapshot } from "@/services/portfolio";

export const dynamic = "force-dynamic";

export const GET = route({}, async () => {
  await runMaintenance();
  recordSnapshot();
  return {
    portfolio: computePortfolio(),
    snapshots: repo.snapshots(),
    quotes: getQuotes(),
    ...getMovers(3),
    market: marketStatus(),
    recentTrades: repo.orders().slice(0, 6),
    pendingApprovals: repo.approvals().filter((a) => a.status === "PENDING"),
    riskEvents: repo.riskEvents().slice(0, 5),
    m91: m91Status(),
    demoMode: appEnv().demoMode,
  };
});
