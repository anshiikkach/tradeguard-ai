import { NextResponse } from "next/server";
import { z } from "zod";
import { OWNER_COOKIE, fail, isOwner, ok, rateLimit, route, safeEqual } from "@/lib/api";
import { appEnv } from "@/config/env";

export const dynamic = "force-dynamic";

export const GET = route({ auth: "public" }, async (req) => {
  const env = appEnv();
  return { required: !!env.ownerToken || env.isProd, configured: !!env.ownerToken, authenticated: isOwner(req) };
});

export const POST = route({ auth: "public", rate: 10 }, async (req) => {
  const env = appEnv();
  const { token } = z.object({ token: z.string().min(1).max(200) }).parse(await req.json());
  if (!env.ownerToken) return fail("NOT_CONFIGURED", "OWNER_ACCESS_TOKEN is not configured.", 400);
  rateLimit("auth-attempt", 20, 60_000);
  if (!safeEqual(token, env.ownerToken)) return fail("UNAUTHORIZED", "Invalid token.", 401);
  const res = NextResponse.json({ ok: true, data: { authenticated: true } });
  res.cookies.set(OWNER_COOKIE, env.ownerToken, { httpOnly: true, sameSite: "strict", secure: env.isProd, path: "/", maxAge: 60 * 60 * 24 * 7 });
  return res;
});

export const DELETE = route({ auth: "public" }, async () => {
  const res = ok({ authenticated: false });
  res.cookies.delete(OWNER_COOKIE);
  return res;
});
