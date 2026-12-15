import { describe, expect, it } from "vitest";
import { repo } from "@/services/database";
import { cancelConditionalOrder, checkConditionalOrders, createConditionalOrder, createOcoOrder } from "@/services/conditional";
import { buildReport } from "@/services/reports";
import { placeOrder } from "@/services/trading";
import { getQuote, setShock } from "@/services/market";
import { setupFreshStore } from "./helpers";

setupFreshStore();
const at = (sym: string, f: number) => Math.round(getQuote(sym).price * f);

describe("trailing stop", () => {
  it("ratchets up with the price and never down, then sells on the fall", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 50 });
    const o = createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "TRAILING_STOP", triggerPrice: 0, quantity: 50, trailPct: 5 });
    const start = o.triggerPrice;
    expect(start).toBe(at("ITC", 0.95));
    setShock("ITC", 1.1); // price rises: stop follows
    await checkConditionalOrders();
    const up = repo.conditionalOrder(o.id)!;
    expect(up.status).toBe("OPEN");
    expect(up.triggerPrice).toBeGreaterThan(start);
    const raised = up.triggerPrice;
    setShock("ITC", 1.05); // small dip, still above the raised stop: no change, no sale
    await checkConditionalOrders();
    const dip = repo.conditionalOrder(o.id)!;
    expect(dip.status).toBe("OPEN");
    expect(dip.triggerPrice).toBe(raised);
    setShock("ITC", 0.9); // falls through the stop
    await checkConditionalOrders();
    expect(repo.conditionalOrder(o.id)!.status).toBe("TRIGGERED");
    expect(repo.holding("ITC")).toBeUndefined();
  });
  it("validates the trail and is sell-only", () => {
    expect(() => createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "TRAILING_STOP", triggerPrice: 0, quantity: 1, trailPct: 0.1 })).toThrow(/Trail/);
    expect(() => createConditionalOrder({ symbol: "ITC", side: "BUY", orderType: "TRAILING_STOP", triggerPrice: 0, quantity: 1, trailPct: 5 })).toThrow(/selling/);
  });
});

describe("target + stop-loss pair", () => {
  it("target fires: sells once and cancels the stop", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 20 });
    const [t, s] = createOcoOrder({ symbol: "ITC", quantity: 20, targetPrice: at("ITC", 1.05), stopPrice: at("ITC", 0.95) });
    setShock("ITC", 1.08);
    expect(await checkConditionalOrders()).toBe(1);
    expect(repo.conditionalOrder(t.id)!.status).toBe("TRIGGERED");
    expect(repo.conditionalOrder(s.id)!.status).toBe("CANCELLED");
    expect(repo.holding("ITC")).toBeUndefined();
    expect(await checkConditionalOrders()).toBe(0);
  });
  it("stop fires: cancels the target", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 20 });
    const [t, s] = createOcoOrder({ symbol: "ITC", quantity: 20, targetPrice: at("ITC", 1.05), stopPrice: at("ITC", 0.95) });
    setShock("ITC", 0.9);
    await checkConditionalOrders();
    expect(repo.conditionalOrder(s.id)!.status).toBe("TRIGGERED");
    expect(repo.conditionalOrder(t.id)!.status).toBe("CANCELLED");
  });
  it("cancelling one leg cancels the pair; the pair commits the shares only once", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 20 });
    const [t, s] = createOcoOrder({ symbol: "ITC", quantity: 20, targetPrice: at("ITC", 1.05), stopPrice: at("ITC", 0.95) });
    expect(() => createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "LIMIT", triggerPrice: at("ITC", 1.2), quantity: 1 })).toThrow(/already/);
    cancelConditionalOrder(t.id);
    expect(repo.conditionalOrder(s.id)!.status).toBe("CANCELLED");
  });
  it("rejects a bracket on the wrong side of the price", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 5 });
    expect(() => createOcoOrder({ symbol: "ITC", quantity: 5, targetPrice: at("ITC", 0.9), stopPrice: at("ITC", 0.8) })).toThrow(/Stop-loss must be below/);
  });
});

describe("reports", () => {
  it("summarise realized P&L, win rate, stocks and sectors", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 90 });
    setShock("ITC", 1.1);
    await placeOrder({ symbol: "ITC", type: "SELL", quantity: 90 });
    await placeOrder({ symbol: "TCS", type: "BUY", quantity: 10 });
    const r = buildReport();
    expect(r.totals.closedTrades).toBe(1);
    expect(r.totals.winRatePct).toBe(100);
    expect(r.totals.realized).toBeGreaterThan(0);
    expect(r.byStock.find((s) => s.symbol === "ITC")!.wins).toBe(1);
    expect(r.byMonth).toHaveLength(1);
    expect(r.sectors).toEqual([expect.objectContaining({ sector: "IT" })]);
    expect(r.sectors[0].pct).toBeCloseTo(100);
  });
});

describe("simulated indices", () => {
  it("builds NIFTY 50, SENSEX, BANK NIFTY and NIFTY IT from the simulated stocks", async () => {
    const { getIndices } = await import("@/services/indices");
    const idx = getIndices();
    expect(idx.map((i) => i.name)).toEqual(["NIFTY 50", "SENSEX", "BANK NIFTY", "NIFTY IT"]);
    for (const i of idx) {
      expect(i.level).toBeGreaterThan(0);
      expect(i.series.length).toBeGreaterThan(60);
      expect(i.simulated).toBe(true);
    }
    const before = idx[2].level;
    setShock("HDFCBANK", 0.9);
    expect(getIndices()[2].level).toBeLessThan(before); // bank index reacts to bank stocks
    expect(getIndices()[3].level).toBe(idx[3].level); // IT index does not
  });
});
