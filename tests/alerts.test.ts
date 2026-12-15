import { describe, expect, it } from "vitest";
import { repo } from "@/services/database";
import { createPriceAlert, cancelPriceAlert, checkPriceAlerts } from "@/services/alerts";
import { applyDecision, placeOrder } from "@/services/trading";
import { getQuote, setMarketFailure, setShock } from "@/services/market";
import { qtyFor, setupFreshStore } from "./helpers";

setupFreshStore();
const target = (sym: string, f: number) => Math.round(getQuote(sym).price * f);

describe("manual order-panel trades", () => {
  it("execute immediately above the high-value threshold by default", async () => {
    repo.saveSettings({ ...repo.settings(), manualApproval: false });
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.order.status).toBe("EXECUTED");
    expect(r.approval).toBeUndefined();
  });
  it("execute immediately even when concentrated (warning only)", async () => {
    repo.saveSettings({ ...repo.settings(), manualApproval: false });
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 400_000) });
    expect(r.order.status).toBe("EXECUTED");
    expect(r.order.riskReasons.join(" ")).toContain("warning only");
  });
  it("still need approval when the owner turns the setting on", async () => {
    const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });
    expect(r.order.status).toBe("PENDING_APPROVAL");
  });
});

describe("price target alerts", () => {
  it("rejects a target that is already hit", () => {
    expect(() => createPriceAlert({ symbol: "WIPRO", direction: "BELOW", targetPrice: target("WIPRO", 1.1), side: "BUY" })).toThrow(/already/);
    expect(() => createPriceAlert({ symbol: "WIPRO", direction: "ABOVE", targetPrice: target("WIPRO", 0.9), side: "SELL" })).toThrow(/already/);
  });

  it("fires once when the price falls to the target and offers a one-tap buy", async () => {
    createPriceAlert({ symbol: "WIPRO", direction: "BELOW", targetPrice: target("WIPRO", 0.97), side: "BUY", quantity: 10 });
    expect(await checkPriceAlerts()).toBe(0); // not hit yet
    setShock("WIPRO", 0.95);
    expect(await checkPriceAlerts()).toBe(1);
    expect(await checkPriceAlerts()).toBe(0); // no repeat alert
    const ap = repo.approvals().find((a) => a.kind === "PRICE_ALERT")!;
    expect(ap.options).toEqual(["Buy 10", "Dismiss"]);
    expect(ap.deliveryStatus).toBe("MOCK_SENT");
    expect(repo.priceAlerts()[0].status).toBe("TRIGGERED");

    expect((await applyDecision(ap.id, "Sell 10", "h")).result).toBe("ignored"); // wrong side is not accepted
    expect(repo.holding("WIPRO")).toBeUndefined();
    await applyDecision(ap.id, "Buy 10", "h");
    expect(repo.holding("WIPRO")?.quantity).toBe(10);
    expect((await applyDecision(ap.id, "Buy 10", "h")).result).toBe("duplicate");
    expect(repo.holding("WIPRO")?.quantity).toBe(10);
  });

  it("Dismiss does not trade; ABOVE alerts fire on a rise; stale data never fires", async () => {
    createPriceAlert({ symbol: "ITC", direction: "ABOVE", targetPrice: target("ITC", 1.03), side: "SELL", quantity: 5 });
    setShock("ITC", 1.05);
    setMarketFailure(true);
    expect(await checkPriceAlerts()).toBe(0);
    setMarketFailure(false);
    expect(await checkPriceAlerts()).toBe(1);
    const ap = repo.approvals().find((a) => a.kind === "PRICE_ALERT")!;
    await applyDecision(ap.id, "Dismiss", "h");
    expect(repo.orders()).toHaveLength(0);
  });

  it("can be cancelled and then never fires", async () => {
    const a = createPriceAlert({ symbol: "SBIN", direction: "BELOW", targetPrice: target("SBIN", 0.97), side: "BUY" });
    cancelPriceAlert(a.id);
    setShock("SBIN", 0.9);
    expect(await checkPriceAlerts()).toBe(0);
  });
});
