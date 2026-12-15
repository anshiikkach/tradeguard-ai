import { describe, expect, it } from "vitest";
import { repo } from "@/services/database";
import { cancelConditionalOrder, checkConditionalOrders, createConditionalOrder } from "@/services/conditional";
import { estimateCharges } from "@/services/charges";
import { moveFunds } from "@/services/funds";
import { placeOrder } from "@/services/trading";
import { getQuote, setShock } from "@/services/market";
import { computePortfolio } from "@/services/portfolio";
import { toPaise } from "@/lib/money";
import { setupFreshStore } from "./helpers";

setupFreshStore();
const at = (sym: string, f: number) => Math.round(getQuote(sym).price * f);

describe("limit orders", () => {
  it("rest until the price is reached, then buy at market", async () => {
    const o = createConditionalOrder({ symbol: "WIPRO", side: "BUY", orderType: "LIMIT", triggerPrice: at("WIPRO", 0.97), quantity: 10 });
    expect(o.status).toBe("OPEN");
    expect(await checkConditionalOrders()).toBe(0);
    expect(repo.wallet().availableBalance).toBe(toPaise(1_000_000)); // nothing reserved or spent while waiting
    setShock("WIPRO", 0.95);
    expect(await checkConditionalOrders()).toBe(1);
    const done = repo.conditionalOrder(o.id)!;
    expect(done.status).toBe("TRIGGERED");
    expect(done.resultStatus).toBe("EXECUTED");
    expect(repo.holding("WIPRO")?.quantity).toBe(10);
    expect(await checkConditionalOrders()).toBe(0); // fires once
    expect(repo.holding("WIPRO")?.quantity).toBe(10);
  });
  it("reject triggers that would execute immediately", () => {
    expect(() => createConditionalOrder({ symbol: "WIPRO", side: "BUY", orderType: "LIMIT", triggerPrice: at("WIPRO", 1.05), quantity: 1 })).toThrow(/market order/);
    expect(() => createConditionalOrder({ symbol: "WIPRO", side: "SELL", orderType: "LIMIT", triggerPrice: at("WIPRO", 0.9), quantity: 1 })).toThrow();
  });
  it("can be cancelled and then never fires", async () => {
    const o = createConditionalOrder({ symbol: "WIPRO", side: "BUY", orderType: "LIMIT", triggerPrice: at("WIPRO", 0.97), quantity: 5 });
    cancelConditionalOrder(o.id);
    setShock("WIPRO", 0.9);
    expect(await checkConditionalOrders()).toBe(0);
    expect(repo.holding("WIPRO")).toBeUndefined();
    expect(() => cancelConditionalOrder(o.id)).toThrow(/already/);
  });
  it("marks the order FAILED when funds are short at trigger time", async () => {
    const o = createConditionalOrder({ symbol: "TCS", side: "BUY", orderType: "LIMIT", triggerPrice: at("TCS", 0.97), quantity: 100_000 });
    setShock("TCS", 0.9);
    await checkConditionalOrders();
    const r = repo.conditionalOrder(o.id)!;
    expect(r.status).toBe("FAILED");
    expect(repo.holding("TCS")).toBeUndefined();
  });
});

describe("stop-loss orders", () => {
  it("sell a holding when the price falls to the trigger", async () => {
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 100 });
    const o = createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "STOP_LOSS", triggerPrice: at("ITC", 0.97), quantity: 100 });
    setShock("ITC", 0.95);
    await checkConditionalOrders();
    expect(repo.conditionalOrder(o.id)!.status).toBe("TRIGGERED");
    expect(repo.holding("ITC")).toBeUndefined();
  });
  it("cannot be placed for shares you do not hold, or for more than is free", async () => {
    expect(() => createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "STOP_LOSS", triggerPrice: at("ITC", 0.9), quantity: 1 })).toThrow(/hold/);
    await placeOrder({ symbol: "ITC", type: "BUY", quantity: 10 });
    createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "STOP_LOSS", triggerPrice: at("ITC", 0.9), quantity: 8 });
    expect(() => createConditionalOrder({ symbol: "ITC", side: "SELL", orderType: "LIMIT", triggerPrice: at("ITC", 1.1), quantity: 5 })).toThrow(/already/);
  });
  it("is only for selling", () => {
    expect(() => createConditionalOrder({ symbol: "ITC", side: "BUY", orderType: "STOP_LOSS", triggerPrice: at("ITC", 0.9), quantity: 1 })).toThrow(/selling/);
  });
});

describe("charges", () => {
  it("are estimated but not applied by default", async () => {
    expect(estimateCharges("BUY", toPaise(100_000)).total).toBeGreaterThan(0);
    const before = repo.wallet().availableBalance;
    const r = await placeOrder({ symbol: "ITC", type: "BUY", quantity: 10 });
    expect(before - repo.wallet().availableBalance).toBe(r.order.totalValue);
    expect(r.order.charges).toBeUndefined();
  });
  it("are deducted and folded into cost basis and P&L when enabled", async () => {
    repo.saveSettings({ ...repo.settings(), chargesEnabled: true });
    const before = repo.wallet().availableBalance;
    const buy = await placeOrder({ symbol: "ITC", type: "BUY", quantity: 100 });
    const c = estimateCharges("BUY", buy.order.totalValue).total;
    expect(buy.order.charges).toBe(c);
    expect(before - repo.wallet().availableBalance).toBe(buy.order.totalValue + c);
    expect(repo.holding("ITC")!.totalCost).toBe(buy.order.totalValue + c);
    const sell = await placeOrder({ symbol: "ITC", type: "SELL", quantity: 100 });
    expect(sell.order.realizedPnl).toBe(-(c + estimateCharges("SELL", sell.order.totalValue).total)); // flat price: loss equals both sides' charges
  });
});

describe("virtual funds", () => {
  it("deposit and withdraw without distorting P&L", () => {
    moveFunds("DEPOSIT", toPaise(50_000));
    expect(repo.wallet().availableBalance).toBe(toPaise(1_050_000));
    expect(computePortfolio().overallPnl).toBe(0);
    moveFunds("WITHDRAW", toPaise(20_000));
    expect(repo.wallet().availableBalance).toBe(toPaise(1_030_000));
    expect(repo.fundTxs()).toHaveLength(2);
  });
  it("reject bad amounts and overdrafts", () => {
    expect(() => moveFunds("WITHDRAW", toPaise(5_000_000))).toThrow(/at most/);
    expect(() => moveFunds("DEPOSIT", 0)).toThrow();
    expect(() => moveFunds("DEPOSIT", 1.5)).toThrow();
    expect(() => moveFunds("DEPOSIT", toPaise(2_00_00_000))).toThrow(/limit/);
  });
});
