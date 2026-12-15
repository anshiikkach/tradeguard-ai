import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createStore, repo, setStore } from "@/services/database";
import { placeOrder } from "@/services/trading";

describe("SQLite persistence (Embarko DATA_DIR)", () => {
  it("survives reopening the database file and rolls back failed transactions", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tg-"));
    const file = path.join(dir, "tradeguard.db");
    setStore(createStore("sqlite", file));
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 12 });
    const cash = repo.wallet().availableBalance;

    setStore(createStore("sqlite", file)); // simulates a restart / redeploy
    expect(repo.wallet().availableBalance).toBe(cash);
    expect(repo.holding("ITC")?.quantity).toBe(12);
    expect(repo.orders()).toHaveLength(1);

    const s = createStore("sqlite", file);
    expect(() => s.tx(() => { s.put("meta", "x", 1); throw new Error("boom"); })).toThrow();
    expect(s.get("meta", "x")).toBeUndefined();
    expect(s.insert("meta", "u", 1)).toBe(true);
    expect(s.insert("meta", "u", 2)).toBe(false);
  });
});
