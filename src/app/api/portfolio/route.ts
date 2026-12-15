import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { runMaintenance } from "@/services/monitor";
import { computePortfolio, recordSnapshot } from "@/services/portfolio";

export const dynamic = "force-dynamic";

export const GET = route({}, async () => {
  await runMaintenance();
  recordSnapshot();
  return { portfolio: computePortfolio(), snapshots: repo.snapshots() };
});
