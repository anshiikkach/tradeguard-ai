import { z } from "zod";
import { route } from "@/lib/api";
import { appEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { repo } from "@/services/database";
import { mockRespond } from "@/services/m91";
import { syncApprovals } from "@/services/trading";

export const dynamic = "force-dynamic";

const Body = z.object({ decision: z.string().min(1).max(24) }).strict();

/** Mock mode only. In real mode the only way to answer is a human responding in the M91 app. */
export const POST = route<{ id: string }>({ rate: 30 }, async (req, { id }) => {
  if (appEnv().m91Mode !== "mock") throw new AppError("MOCK_DISABLED", "Mock approvals are disabled in real M91 mode. Answer in the M91 app.", 403);
  const { decision } = Body.parse(await req.json());
  const a = repo.approval(id);
  if (!a) throw new AppError("NOT_FOUND", "Approval request not found.", 404);
  if (!(a.options ?? []).includes(decision)) throw new AppError("INVALID_RESPONSE", "That response is not offered for this request.", 422);
  mockRespond(a.customId, decision);
  await syncApprovals(true); // same read-back path the real mode uses
  return { approval: repo.approval(id), order: a.orderId ? repo.order(a.orderId) : undefined };
});
