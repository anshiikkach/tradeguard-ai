import { NextResponse } from "next/server";
import { route, safeEqual } from "@/lib/api";
import { appEnv } from "@/config/env";
import { AppError } from "@/lib/errors";
import { repo } from "@/services/database";
import { getM91 } from "@/services/m91";
import { applyDecision } from "@/services/trading";

export const dynamic = "force-dynamic";

/**
 * M91 callback receiver. M91 signs callbacks with a secret that is not exposed yet (per its docs), so the body is
 * treated as a *signal only*: we look up our own approval by correlation id, then READ THE DECISION BACK from M91
 * with the private send link and act on that. Forged bodies therefore cannot approve anything.
 */
export const POST = route({ auth: "public", rate: 120 }, async (req) => {
  const env = appEnv();
  if (env.m91Mode !== "real") throw new AppError("MOCK_MODE", "Callbacks are only used in real M91 mode.", 400);
  if (env.m91CallbackSecret) {
    const t = new URL(req.url).searchParams.get("token") ?? "";
    if (!t || !safeEqual(t, env.m91CallbackSecret)) throw new AppError("UNAUTHORIZED", "Invalid callback token.", 401);
  }
  const body = (await req.json().catch(() => ({}))) as { alert?: { customId?: unknown } };
  const customId = typeof body.alert?.customId === "string" ? body.alert.customId.slice(0, 200) : "";
  const approval = repo.approvals().find((a) => a.customId === customId);
  if (!approval) return NextResponse.json({ ok: true, ignored: true }); // unknown ids are ignored, not errors
  const d = await getM91().readDecision(approval.customId);
  if (d?.label) await applyDecision(approval.id, d.label, d.by);
  return NextResponse.json({ ok: true });
});
