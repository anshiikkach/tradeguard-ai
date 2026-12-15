import { describe, expect, it } from "vitest";
import { repo } from "@/services/database";
import { placeOrder, cancelOrder } from "@/services/trading";
import { computePortfolio } from "@/services/portfolio";
import { getQuote, setShock } from "@/services/market";
import { INITIAL_BALANCE } from "@/services/database";
import { qtyFor, setupFreshStore } from "./helpers";

setupFreshStore();

describe("paper trading", () => {
  it("executes a normal buy and updates wallet + holdings", async () => {
    const q = qtyFor("ITC", 10_000);
    const { order } = await placeOrder({ symbol: "ITC", type: "BUY", quantity: q });
    expect(order.status).toBe("EXECUTED");
    const price = getQuote("ITC").price;
    expect(repo.wallet().availableBalance).toBe(INITIAL_BALANCE - price * q);
    expect(repo.holding("ITC")?.quantity).toBe(q);
  });

  it("executes a normal sell and records realized P&L", async () => {
    const q = qtyFor("ITC", 20_000);
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: q });
    setShock("ITC", 1.1);
    const { order } = await placeOrder({ symbol: "ITC", type: "SELL", quantity: q });
    expect(order.status).toBe("EXECUTED");
    expect(order.realizedPnl).toBeGreaterThan(0);
    expect(repo.holding("ITC")).toBeUndefined();
    expect(computePortfolio().realized).toBe(order.realizedPnl);
  });

  it("rejects insufficient balance and never goes negative", async () => {
    await expect(placeOrder({ symbol: "TCS", type: "BUY", quantity: 100_000 })).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
    expect(repo.wallet().availableBalance).toBe(INITIAL_BALANCE);
  });

  it("rejects selling more than owned", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 10 });
    await expect(placeOrder({ symbol: "ITC", type: "SELL", quantity: 11 })).rejects.toMatchObject({ code: "INSUFFICIENT_HOLDINGS" });
    expect(repo.holding("ITC")?.quantity).toBe(10);
  });

  it("rejects non-integer and non-positive quantities", async () => {
    await expect(placeOrder({ symbol: "ITC", type: "BUY", quantity: 1.5 })).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    await expect(placeOrder({ symbol: "ITC", type: "BUY", quantity: 0 })).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
  });

  it("computes weighted average purchase price and unrealized P&L", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 10, idempotencyKey: "k-avg-0001" });
    const p1 = getQuote("ITC").price;
    setShock("ITC", 1.2);
    const p2 = getQuote("ITC").price;
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 30, idempotencyKey: "k-avg-0002" });
    const h = computePortfolio().holdings[0];
    expect(h.avgPrice).toBe(Math.round((p1 * 10 + p2 * 30) / 40));
    setShock("ITC", 1.5);
    const now = getQuote("ITC").price;
    expect(computePortfolio().unrealized).toBe(now * 40 - (p1 * 10 + p2 * 30));
  });

  it("returns the same order for a duplicate submission (idempotency)", async () => {
    const a = await placeOrder({ symbol: "ITC", type: "BUY", quantity: 5, idempotencyKey: "dup-key-0001" });
    const b = await placeOrder({ symbol: "ITC", type: "BUY", quantity: 5, idempotencyKey: "dup-key-0001" });
    expect(b.duplicate).toBe(true);
    expect(b.order.id).toBe(a.order.id);
    expect(repo.holding("ITC")?.quantity).toBe(5);
  });

  it("serializes concurrent buys without overspending", async () => {
    const q = qtyFor("TCS", 40_000);
    const rs = await Promise.allSettled(Array.from({ length: 40 }, (_, i) => placeOrder({ symbol: "RELIANCE", type: "BUY", quantity: Math.max(1, q), idempotencyKey: `conc-${i}-abcdef` })));
    expect(repo.wallet().availableBalance).toBeGreaterThanOrEqual(0);
    expect(rs.some((r) => r.status === "fulfilled")).toBe(true);
  });

  it("blocks trading while paused", async () => {
    const w = repo.wallet();
    repo.saveWallet({ ...w, tradingPaused: true });
    await expect(placeOrder({ symbol: "ITC", type: "BUY", quantity: 1 })).rejects.toMatchObject({ code: "TRADING_PAUSED" });
  });

  it("blocks trading when market data is stale", async () => {
    const { setMarketFailure } = await import("@/services/market");
    setMarketFailure(true);
    await expect(placeOrder({ symbol: "ITC", type: "BUY", quantity: 1 })).rejects.toMatchObject({ code: "MARKET_DATA_UNAVAILABLE" });
    expect(repo.orders()).toHaveLength(0);
  });

  it("cancelling a pending order never touches the balance", async () => {
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.order.status).toBe("PENDING_APPROVAL");
    const c = await cancelOrder(r.order.id);
    expect(c.status).toBe("CANCELLED");
    expect(repo.wallet().availableBalance).toBe(INITIAL_BALANCE);
    expect(repo.approval(r.approval!.id)?.status).toBe("CANCELLED");
  });
});
