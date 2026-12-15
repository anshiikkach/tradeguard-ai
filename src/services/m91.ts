/**
 * M91 integration (https://m91.msg91.com, API: https://m91-api.msg91.com/api/public/api.md).
 *
 * Documented mechanism used here:
 *  - raise an alert:      POST <send link>                 (title, description, severity, customId, responseOptions)
 *  - read the human reply: GET  <send link>/alerts/<customId> -> data.decision ({label,...} or null)
 *  - close the alert:     POST <send link>/close           ({customId})
 * The send link is the credential: it is read from M91_SEND_LINK, kept server-side, never logged or returned.
 * M91 can also POST a callback, but its HMAC secret is not exposed yet, so callbacks are treated as a *signal*
 * only; the decision is always read back from M91 with the private link before anything is acted on.
 */
import { appEnv, type M91Mode } from "@/config/env";
import { repo } from "@/services/database";
import type { RiskLevel } from "@/types";

export class M91Error extends Error {
  constructor(
    message: string,
    public retryable = false,
  ) {
    super(message);
  }
}

export interface M91SendInput {
  customId: string;
  title: string;
  description: string;
  severity: Exclude<RiskLevel, "LOW">;
  /** Response labels. Every option is a SHARED answer (one person's answer settles it). */
  options: string[];
}
export interface M91SendResult {
  ref: string;
  delivered: number;
  deduplicated: boolean;
}
export interface M91Decision {
  label: string | null;
  by?: string;
  at?: string;
  status?: string;
}
export interface M91Provider {
  mode: M91Mode;
  send(i: M91SendInput): Promise<M91SendResult>;
  readDecision(customId: string): Promise<M91Decision | null>;
  close(customId: string): Promise<void>;
}

// ---------------- Mock provider ----------------
interface MockAlert extends M91SendInput {
  ref: string;
  status: "OPEN" | "CLOSED";
  decision: M91Decision | null;
}

export const mockProvider: M91Provider = {
  mode: "mock",
  async send(i) {
    const existing = repo.meta<MockAlert>(`m91mock:${i.customId}`);
    if (existing && existing.status === "OPEN") return { ref: existing.ref, delivered: 0, deduplicated: true };
    const a: MockAlert = { ...i, ref: `mock_${i.customId}`, status: "OPEN", decision: null };
    repo.setMeta(`m91mock:${i.customId}`, a);
    return { ref: a.ref, delivered: 1, deduplicated: false };
  },
  async readDecision(customId) {
    return repo.meta<MockAlert>(`m91mock:${customId}`)?.decision ?? null;
  },
  async close(customId) {
    const a = repo.meta<MockAlert>(`m91mock:${customId}`);
    if (a) repo.setMeta(`m91mock:${customId}`, { ...a, status: "CLOSED" });
  },
};

/** Mock-mode only: simulate the human tapping a response button in the M91 app. */
export function mockRespond(customId: string, label: string, by = "mock-human") {
  const a = repo.meta<MockAlert>(`m91mock:${customId}`);
  if (!a) throw new M91Error("No mock alert exists for this request.");
  if (a.decision) return; // one SHARED response is final
  repo.setMeta(`m91mock:${customId}`, { ...a, decision: { label, by, at: new Date().toISOString(), status: "RESOLVED" } });
}

// ---------------- Real provider ----------------
async function call(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init.timeoutMs ?? 8000);
  try {
    return await fetch(url, { ...init, signal: ctl.signal, cache: "no-store" });
  } catch {
    // Do not surface the URL (it embeds the credential).
    throw new M91Error("Could not reach M91 (network error or timeout).", true);
  } finally {
    clearTimeout(t);
  }
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let n = 0; n < attempts; n++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!(e instanceof M91Error) || !e.retryable) throw e;
      await new Promise((r) => setTimeout(r, 400 * (n + 1)));
    }
  }
  throw last;
}

function link(): string {
  const l = appEnv().m91SendLink;
  if (!l) throw new M91Error("M91_SEND_LINK is not configured. Real mode never falls back to mock.");
  return l.replace(/\/+$/, "");
}

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: { code?: string; message?: string };
}

async function parse<T>(res: Response): Promise<Envelope<T>> {
  try {
    return (await res.json()) as Envelope<T>;
  } catch {
    return { success: false, error: { message: `M91 returned HTTP ${res.status} with a non-JSON body.` } };
  }
}

export const realProvider: M91Provider = {
  mode: "real",
  async send(i) {
    const env = appEnv();
    const callbackBase = env.appUrl.startsWith("https://") && !/localhost|127\.0\.0\.1/.test(env.appUrl) ? env.appUrl : "";
    const body: Record<string, unknown> = {
      title: i.title.slice(0, 2000),
      description: i.description.slice(0, 2000),
      severity: i.severity,
      customId: i.customId,
      responseOptions: i.options.map((label) => ({ label: label.slice(0, 24), effect: "SHARED" })),
      isAutoClose: false,
    };
    if (callbackBase) {
      const secret = env.m91CallbackSecret ? `?token=${encodeURIComponent(env.m91CallbackSecret)}` : "";
      body.callbackUrl = `${callbackBase}/api/m91/callback${secret}`;
    }
    return withRetry(async () => {
      const res = await call(link(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await parse<{ _id: string; delivered?: number; deduplicated?: boolean }>(res);
      if (!res.ok || !j.success || !j.data) {
        throw new M91Error(`M91 rejected the request: ${j.error?.code ?? res.status} ${j.error?.message ?? ""}`.trim(), res.status >= 500 || res.status === 429);
      }
      const delivered = j.data.delivered ?? 0;
      const dedup = !!j.data.deduplicated;
      // A 2xx with delivered=0 (and not a deduplicated repeat) means nobody was reached: that is a failure.
      if (delivered === 0 && !dedup) throw new M91Error("M91 accepted the alert but delivered it to nobody (channel empty, members not accepted, or muted).");
      return { ref: j.data._id, delivered, deduplicated: dedup };
    });
  },
  async readDecision(customId) {
    const res = await call(`${link()}/alerts/${encodeURIComponent(customId)}`);
    if (res.status === 404) return null;
    const j = await parse<{ decision: { label: string; by?: unknown; at?: string } | null; status?: string }>(res);
    if (!res.ok || !j.success || !j.data) throw new M91Error(`Could not read the M91 alert: ${j.error?.code ?? res.status}`, res.status >= 500);
    const d = j.data.decision;
    if (!d) return { label: null, status: j.data.status };
    const by = typeof d.by === "object" && d.by ? String((d.by as { id?: unknown }).id ?? "") : d.by != null ? String(d.by) : undefined;
    return { label: d.label, by, at: d.at, status: j.data.status };
  },
  async close(customId) {
    const res = await call(`${link()}/close`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ customId }) });
    if (res.ok || res.status === 404 || res.status === 403) return; // nothing to close counts as success
    throw new M91Error(`Could not close the M91 alert (HTTP ${res.status}).`, res.status >= 500);
  },
};

export function getM91(): M91Provider {
  return appEnv().m91Mode === "real" ? realProvider : mockProvider;
}

export function m91Status() {
  const env = appEnv();
  const configured = env.m91Mode === "mock" ? true : !!env.m91SendLink;
  return {
    mode: env.m91Mode,
    configured,
    callbackSecretSet: !!env.m91CallbackSecret,
    authorizedRespondersConfigured: env.m91AuthorizedResponders.length > 0,
    note:
      env.m91Mode === "mock"
        ? "Mock mode: no real M91 requests are sent. Approvals are simulated locally."
        : configured
          ? "Real mode: attention requests go to M91. Use 'Test connection' to verify (raises no alert)."
          : "Real mode selected but M91_SEND_LINK is missing. Requests will fail safely and stay pending.",
  };
}

/** Verify the send link without raising an alert (a bare GET on the link is documented as the connection test). */
export async function checkM91Connection(): Promise<{ ok: boolean; channel?: string; error?: string }> {
  if (appEnv().m91Mode !== "real") return { ok: true, channel: "mock (no connection needed)" };
  try {
    const res = await call(link());
    const j = await parse<{ ok?: boolean; channel?: { name?: string } }>(res);
    if (!res.ok || !j.success) return { ok: false, error: j.error?.message ?? `HTTP ${res.status}` };
    return { ok: true, channel: j.data?.channel?.name };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Unknown error" };
  }
}
