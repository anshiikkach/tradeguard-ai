import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { appEnv } from "@/config/env";
import { AppError } from "@/lib/errors";

export const OWNER_COOKIE = "tg_owner";

const sha = (s: string) => createHash("sha256").update(s).digest();
export const safeEqual = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

const buckets = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { n: 1, reset: now + windowMs });
    return;
  }
  if (++b.n > limit) throw new AppError("RATE_LIMITED", "Too many requests. Please slow down.", 429);
}
export const clearRateLimits = () => buckets.clear();

export function isOwner(req: NextRequest): boolean {
  const env = appEnv();
  if (!env.ownerToken) return !env.isProd; // dev: open; production without a token: locked
  const supplied = req.cookies.get(OWNER_COOKIE)?.value ?? req.headers.get("x-owner-token") ?? "";
  return !!supplied && safeEqual(supplied, env.ownerToken);
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: { "Cache-Control": "no-store" } });
}

export function fail(code: string, message: string, status: number, details?: unknown) {
  return NextResponse.json({ ok: false, error: { code, message, details } }, { status, headers: { "Cache-Control": "no-store" } });
}

interface Opts {
  /** 'owner' (default) requires owner access; 'public' is open (simulated market data only). */
  auth?: "owner" | "public";
  /** Requests per minute per client for this route (default 60). */
  rate?: number;
  /** Requires DEMO_MODE (demo scenarios and reset). */
  demo?: boolean;
}

type Ctx<P> = { params: Promise<P> };

export function route<P = Record<string, string>>(opts: Opts, fn: (req: NextRequest, params: P) => Promise<unknown>) {
  return async (req: NextRequest, ctx?: Ctx<P>) => {
    try {
      const env = appEnv();
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
      rateLimit(`${ip}:${req.method}:${new URL(req.url).pathname}`, opts.rate ?? 60);
      if ((opts.auth ?? "owner") === "owner" && !isOwner(req)) {
        if (!env.ownerToken && env.isProd) return fail("OWNER_TOKEN_REQUIRED", "Set OWNER_ACCESS_TOKEN to use this deployment.", 403);
        return fail("UNAUTHORIZED", "Owner access required.", 401);
      }
      if (opts.demo && !env.demoMode) return fail("DEMO_DISABLED", "Demo controls are disabled (DEMO_MODE=false).", 403);
      const result = await fn(req, ctx ? await ctx.params : ({} as P));
      if (result instanceof NextResponse) return result;
      return ok(result);
    } catch (e) {
      if (e instanceof AppError) return fail(e.code, e.message, e.status, e.details);
      if (e instanceof ZodError) return fail("VALIDATION_ERROR", e.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "), 422);
      if (e instanceof SyntaxError) return fail("BAD_JSON", "Request body must be valid JSON.", 400);
      console.error("[api] unexpected error:", e instanceof Error ? e.message : "unknown");
      return fail("INTERNAL_ERROR", "Something went wrong. Please try again.", 500);
    }
  };
}
