import { route } from "@/lib/api";
import { repo } from "@/services/database";
import { runMaintenance } from "@/services/monitor";

export const dynamic = "force-dynamic";

export const GET = route({}, async () => {
  await runMaintenance();
  return { items: repo.activity().slice(0, 25), pendingApprovals: repo.approvals().filter((a) => a.status === "PENDING").length };
});
