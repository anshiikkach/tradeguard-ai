/**
 * Persistence layer.
 *
 * Embarko (https://embarko.ai/docs/data.md) documents NO managed database: persistent data is a SQLite file
 * under the DATA_DIR directory it provides. This service therefore stores documents in SQLite (node:sqlite,
 * built into Node >= 22.5, no extra dependency) when DATA_DIR is set, and otherwise falls back to an explicitly
 * labelled, non-persistent in-memory store (used by tests and the temporary demo mode).
 *
 * Atomicity: node:sqlite is synchronous and single-process, so `tx()` runs inside BEGIN IMMEDIATE ... COMMIT and
 * nothing else can interleave in this process. Multi-process deployments are NOT supported (Embarko runs one process).
 */
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { appEnv } from "@/config/env";
import { toPaise } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { SYMBOLS } from "@/config/stocks";
import type { ActivityLog, ApprovalRequest, Holding, PriceAlert, RiskEvent, Settings, TradeOrder, Wallet, AiProposal, ConditionalOrder, FundTx } from "@/types";

export const INITIAL_BALANCE = toPaise(1_000_000);

export interface Store {
  kind: "sqlite" | "memory";
  location: string;
  get<T>(col: string, id: string): T | undefined;
  put(col: string, id: string, v: unknown): void;
  /** Insert only if absent (unique constraint). Returns false when the id already exists. */
  insert(col: string, id: string, v: unknown): boolean;
  list<T>(col: string): T[];
  remove(col: string, id: string): void;
  clear(): void;
  tx<T>(fn: () => T): T;
}

class MemoryStore implements Store {
  kind = "memory" as const;
  location = "in-memory (non-persistent)";
  private data = new Map<string, Map<string, string>>();
  private depth = 0;
  private col(c: string) {
    let m = this.data.get(c);
    if (!m) this.data.set(c, (m = new Map()));
    return m;
  }
  get<T>(c: string, id: string) {
    const s = this.col(c).get(id);
    return s === undefined ? undefined : (JSON.parse(s) as T);
  }
  put(c: string, id: string, v: unknown) {
    this.col(c).set(id, JSON.stringify(v));
  }
  insert(c: string, id: string, v: unknown) {
    if (this.col(c).has(id)) return false;
    this.put(c, id, v);
    return true;
  }
  list<T>(c: string) {
    return [...this.col(c).values()].map((s) => JSON.parse(s) as T);
  }
  remove(c: string, id: string) {
    this.col(c).delete(id);
  }
  clear() {
    this.data.clear();
  }
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    const snap = new Map([...this.data].map(([k, v]) => [k, new Map(v)]));
    this.depth++;
    try {
      return fn();
    } catch (e) {
      this.data = snap;
      throw e;
    } finally {
      this.depth--;
    }
  }
}

class SqliteStore implements Store {
  kind = "sqlite" as const;
  private db: DatabaseSync;
  private depth = 0;
  constructor(public location: string) {
    const sqlite = process.getBuiltinModule("node:sqlite") as typeof import("node:sqlite");
    fs.mkdirSync(path.dirname(location), { recursive: true });
    this.db = new sqlite.DatabaseSync(location);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (col, id))",
    );
  }
  get<T>(c: string, id: string) {
    const r = this.db.prepare("SELECT json FROM docs WHERE col = ? AND id = ?").get(c, id) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as T) : undefined;
  }
  put(c: string, id: string, v: unknown) {
    this.db
      .prepare("INSERT INTO docs (col, id, json) VALUES (?, ?, ?) ON CONFLICT(col, id) DO UPDATE SET json = excluded.json")
      .run(c, id, JSON.stringify(v));
  }
  insert(c: string, id: string, v: unknown) {
    const r = this.db.prepare("INSERT OR IGNORE INTO docs (col, id, json) VALUES (?, ?, ?)").run(c, id, JSON.stringify(v));
    return Number(r.changes) > 0;
  }
  list<T>(c: string) {
    const rows = this.db.prepare("SELECT json FROM docs WHERE col = ? ORDER BY rowid").all(c) as { json: string }[];
    return rows.map((r) => JSON.parse(r.json) as T);
  }
  remove(c: string, id: string) {
    this.db.prepare("DELETE FROM docs WHERE col = ? AND id = ?").run(c, id);
  }
  clear() {
    this.db.exec("DELETE FROM docs");
  }
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.db.exec("BEGIN IMMEDIATE");
    this.depth++;
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      this.depth--;
    }
  }
}

const g = globalThis as unknown as { __tgStore?: Store };

export function createStore(kind: "memory" | "sqlite", file?: string): Store {
  return kind === "sqlite" ? new SqliteStore(file!) : new MemoryStore();
}

/** Replace the active store (tests). */
export function setStore(s: Store | undefined) {
  g.__tgStore = s;
  if (s) initData(s);
}

export function getStore(): Store {
  if (!g.__tgStore) {
    const env = appEnv();
    const useSqlite = env.databaseMode !== "memory" && !!env.dataDir;
    if (env.databaseMode === "sqlite" && !env.dataDir) {
      throw new Error("DATABASE_MODE=sqlite requires DATA_DIR to be set.");
    }
    g.__tgStore = createStore(useSqlite ? "sqlite" : "memory", useSqlite ? path.join(env.dataDir, "tradeguard.db") : undefined);
    initData(g.__tgStore);
  }
  return g.__tgStore;
}

export const defaultSettings = (): Settings => ({
  id: "settings",
  highValueThreshold: toPaise(50_000),
  aiTradeThreshold: toPaise(25_000),
  dailyLossPct: 5,
  priceDropPct: 5,
  concentrationPct: 30,
  approvalTimeoutMin: 30,
  priceMoveTolerancePct: 2,
  monitorEnabled: true,
  manualApproval: false,
  watchlist: SYMBOLS.slice(0, 4),
  chargesEnabled: false,
});

/** Create the wallet and settings on first use. Idempotent. */
export function initData(s: Store) {
  s.tx(() => {
    if (!s.get("wallet", "wallet")) {
      const t = nowIso();
      const w: Wallet = {
        id: "wallet",
        initialBalance: INITIAL_BALANCE,
        availableBalance: INITIAL_BALANCE,
        tradingPaused: false,
        createdAt: t,
        updatedAt: t,
      };
      s.put("wallet", "wallet", w);
    }
    if (!s.get("settings", "settings")) s.put("settings", "settings", defaultSettings());
  });
}

export function resetData() {
  const s = getStore();
  s.tx(() => {
    s.clear();
  });
  initData(s);
}

const db = () => getStore();

export const repo = {
  wallet: () => db().get<Wallet>("wallet", "wallet")!,
  saveWallet: (w: Wallet) => db().put("wallet", "wallet", { ...w, updatedAt: nowIso() }),
  settings: () => ({ ...defaultSettings(), ...db().get<Settings>("settings", "settings") }),
  saveSettings: (s: Settings) => db().put("settings", "settings", s),
  holdings: () => db().list<Holding>("holdings").filter((h) => h.quantity > 0),
  holding: (symbol: string) => db().get<Holding>("holdings", symbol),
  saveHolding: (h: Holding) => (h.quantity > 0 ? db().put("holdings", h.id, h) : db().remove("holdings", h.id)),
  order: (id: string) => db().get<TradeOrder>("orders", id),
  orders: () => db().list<TradeOrder>("orders").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  saveOrder: (o: TradeOrder) => db().put("orders", o.id, { ...o, updatedAt: nowIso() }),
  approval: (id: string) => db().get<ApprovalRequest>("approvals", id),
  approvals: () => db().list<ApprovalRequest>("approvals").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  saveApproval: (a: ApprovalRequest) => db().put("approvals", a.id, a),
  riskEvent: (id: string) => db().get<RiskEvent>("riskEvents", id),
  riskEvents: () => db().list<RiskEvent>("riskEvents").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  saveRiskEvent: (e: RiskEvent) => db().put("riskEvents", e.id, e),
  priceAlerts: () => db().list<PriceAlert>("priceAlerts").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  priceAlert: (id: string) => db().get<PriceAlert>("priceAlerts", id),
  savePriceAlert: (a: PriceAlert) => db().put("priceAlerts", a.id, a),
  conditionalOrders: () => db().list<ConditionalOrder>("condOrders").sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  conditionalOrder: (id: string) => db().get<ConditionalOrder>("condOrders", id),
  saveConditionalOrder: (o: ConditionalOrder) => db().put("condOrders", o.id, o),
  fundTxs: () => db().list<FundTx>("fundTxs").sort((a, b) => b.at.localeCompare(a.at)),
  saveFundTx: (f: FundTx) => db().put("fundTxs", f.id, f),
  proposal: (id: string) => db().get<AiProposal>("proposals", id),
  saveProposal: (p: AiProposal) => db().put("proposals", p.id, p),
  meta: <T>(key: string) => db().get<T>("meta", key),
  setMeta: (key: string, v: unknown) => db().put("meta", key, v),
  snapshots: () => db().list<{ at: string; value: number }>("snapshots"),
  addSnapshot: (v: { at: string; value: number }) => db().put("snapshots", v.at + Math.random().toString(36).slice(2, 6), v),
  activity: () => db().list<ActivityLog>("activity").sort((a, b) => b.at.localeCompare(a.at)),
  log(eventType: string, description: string, relatedId?: string) {
    const l: ActivityLog = { id: newId("act"), eventType, description, relatedId, at: nowIso() };
    db().put("activity", l.id, l);
  },
};
