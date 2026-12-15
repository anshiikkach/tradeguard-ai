"use client";
import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init?.method ?? "GET",
      headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError("NETWORK", "Cannot reach the server. Check your connection.", 0);
  }
  let json: { ok?: boolean; data?: T; error?: { code: string; message: string } } = {};
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  if (res.status === 401 || res.status === 403) window.dispatchEvent(new CustomEvent("tg:unauthorized", { detail: json.error?.code }));
  if (!res.ok || !json.ok) throw new ApiError(json.error?.code ?? "ERROR", json.error?.message ?? `Request failed (${res.status})`, res.status);
  return json.data as T;
}

export function useApi<T>(url: string | null, opts: { interval?: number } = {}) {
  const [state, setState] = useState<{ url: string | null; data?: T; error?: ApiError }>({ url });

  const load = useCallback(async () => {
    if (!url) return;
    try {
      const d = await api<T>(url);
      setState({ url, data: d });
    } catch (e) {
      setState((s) => ({ url, data: s.url === url ? s.data : undefined, error: e as ApiError }));
    }
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!opts.interval) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, opts.interval);
    return () => clearInterval(t);
  }, [opts.interval, load]);

  const cur = state.url === url ? state : { url };
  return { data: cur.data, error: cur.error, loading: !!url && !cur.data && !cur.error, reload: load };
}

export const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");
