import { describe, expect, it } from "vitest";
import { INITIAL_BALANCE, repo } from "@/services/database";
import { applyDecision, expireDueApprovals, placeOrder, syncApprovals } from "@/services/trading";
import { mockRespond } from "@/services/m91";
import { acceptProposal } from "@/services/ai";
import { runMonitor } from "@/services/monitor";
import { getQuote, setShock } from "@/services/market";
import { qtyFor, setupFreshStore } from "./helpers";

setupFreshStore();
const big = () => placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000) });

describe("human approval workflow (mock M91)", () => {
  it("holds a high-value trade as PENDING_APPROVAL without touching money", async () => {
    const r = await big();
    expect(r.order.status).toBe("PENDING_APPROVAL");
    expect(r.approval?.status).toBe("PENDING");
    expect(r.approval?.deliveryStatus).toBe("MOCK_SENT");
    expect(repo.wallet().availableBalance).toBe(INITIAL_BALANCE);
    expect(repo.holding("TCS")).toBeUndefined();
  });

  it("executes after a human approves", async () => {
    const r = await big();
    mockRespond(r.approval!.customId, "Approve");
    await syncApprovals(true);
    expect(repo.order(r.order.id)?.status).toBe("EXECUTED");
    expect(repo.approval(r.approval!.id)?.status).toBe("APPROVED");
    expect(repo.holding("TCS")?.quantity).toBe(r.order.quantity);
  });

  it("never executes after a rejection", async () => {
    const r = await big();
    mockRespond(r.approval!.customId, "Reject");
    await syncApprovals(true);
    expect(repo.order(r.order.id)?.status).toBe("REJECTED");
    expect(repo.wallet().availableBalance).toBe(INITIAL_BALANCE);
  });

  it("expires an unanswered approval and never executes it", async () => {
    const r = await big();
    repo.saveApproval({ ...repo.approval(r.approval!.id)!, expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(await expireDueApprovals()).toBe(1);
    expect(repo.order(r.order.id)?.status).toBe("EXPIRED");
    const late = await applyDecision(r.approval!.id, "Approve", "someone");
    expect(late.result).toBe("duplicate");
    expect(repo.wallet().availableBalance).toBe(INITIAL_BALANCE);
  });

  it("rejects a late approval whose deadline passed before the server noticed", async () => {
    const r = await big();
    repo.saveApproval({ ...repo.approval(r.approval!.id)!, expiresAt: new Date(Date.now() - 1000).toISOString() });
    const res = await applyDecision(r.approval!.id, "Approve");
    expect(res.result).toBe("expired");
    expect(repo.holding("TCS")).toBeUndefined();
  });

  it("ignores a duplicate callback (executes exactly once)", async () => {
    const r = await big();
    const a = await applyDecision(r.approval!.id, "Approve", "h1");
    const b = await applyDecision(r.approval!.id, "Approve", "h1");
    const c = await applyDecision(r.approval!.id, "Reject", "h1");
    expect(a.result).toBe("applied");
    expect(b.result).toBe("duplicate");
    expect(c.result).toBe("duplicate");
    expect(repo.holding("TCS")?.quantity).toBe(r.order.quantity);
    expect(repo.order(r.order.id)?.status).toBe("EXECUTED");
  });

  it("ignores unknown decision labels and unauthorized responders", async () => {
    const r = await big();
    expect((await applyDecision(r.approval!.id, "Maybe")).result).toBe("ignored");
    process.env.M91_AUTHORIZED_RESPONDER_IDS = "boss";
    expect((await applyDecision(r.approval!.id, "Approve", "stranger")).result).toBe("ignored");
    expect(repo.approval(r.approval!.id)?.status).toBe("PENDING");
    expect((await applyDecision(r.approval!.id, "Approve", "boss")).result).toBe("applied");
  });

  it("voids the approval and re-requests when the price moved materially", async () => {
    const r = await big();
    setShock("TCS", 1.05);
    const res = await applyDecision(r.approval!.id, "Approve");
    expect(res.result).toBe("reapproval");
    expect(repo.order(r.order.id)?.status).toBe("EXPIRED");
    expect(res.newApproval?.status).toBe("PENDING");
    expect(repo.holding("TCS")).toBeUndefined();
  });

  it("fails an approved trade whose funds vanished (revalidation)", async () => {
    const r = await big();
    repo.saveWallet({ ...repo.wallet(), availableBalance: 100 });
    await applyDecision(r.approval!.id, "Approve");
    expect(repo.order(r.order.id)?.status).toBe("FAILED");
    expect(repo.wallet().availableBalance).toBe(100);
  });

  it("AI proposals are validated and still need human approval when high-risk", async () => {
    expect(acceptProposal({ symbol: "FAKE", action: "BUY", quantity: 5, riskLevel: "LOW", explanation: "x" })).toBeUndefined();
    expect(acceptProposal({ symbol: "TCS", action: "BUY", quantity: -3, riskLevel: "LOW", explanation: "x" })).toBeUndefined();
    expect(acceptProposal({ symbol: "TCS", action: "SELL", quantity: 5, riskLevel: "LOW", explanation: "x" })).toBeUndefined(); // nothing held
    const p = acceptProposal({ symbol: "INFY", action: "BUY", quantity: 5, riskLevel: "HIGH", explanation: "ai idea" })!;
    expect(p.estimatedValue).toBe(getQuote("INFY").price * 5); // price from our data
    const r = await placeOrder({ proposalId: p.id });
    expect(r.order.source).toBe("AI");
    expect(r.order.status).toBe("PENDING_APPROVAL");
    expect((await placeOrder({ proposalId: p.id })).duplicate).toBe(true);
  });
});

describe("risk monitor (mock M91)", () => {
  it("pauses trading on a daily loss and asks for human review once", async () => {
    for (const s of ["RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "AXISBANK", "WIPRO"]) await placeOrder({ symbol: s, type: "BUY", quantity: qtyFor(s, 48_000) });
    for (const h of repo.holdings()) setShock(h.symbol, 0.7);
    await runMonitor();
    await runMonitor();
    expect(repo.wallet().tradingPaused).toBe(true);
    const events = repo.riskEvents().filter((e) => e.type === "PORTFOLIO_LOSS");
    expect(events).toHaveLength(1);
    const ap = repo.approvals().filter((a) => a.kind === "RESUME_TRADING");
    expect(ap).toHaveLength(1);
    await expect(placeOrder({ symbol: "ITC", type: "BUY", quantity: 1 })).rejects.toMatchObject({ code: "TRADING_PAUSED" });
    await applyDecision(ap[0].id, "Approve", "human");
    expect(repo.wallet().tradingPaused).toBe(false);
    await runMonitor(); // same-day resolved event must not re-pause
    expect(repo.wallet().tradingPaused).toBe(false);
  });

  it("raises one price-drop event without selling", async () => {
    await placeOrder({ symbol: "SBIN", type: "BUY", quantity: 20 });
    setShock("SBIN", 0.9);
    await runMonitor();
    await runMonitor();
    expect(repo.riskEvents().filter((e) => e.type === "PRICE_DROP")).toHaveLength(1);
    expect(repo.holding("SBIN")?.quantity).toBe(20);
  });

  it("market data failure creates one event and resolves on recovery", async () => {
    const { setMarketFailure } = await import("@/services/market");
    setMarketFailure(true);
    await runMonitor();
    await runMonitor();
    expect(repo.riskEvents().filter((e) => e.type === "MARKET_DATA" && e.status !== "RESOLVED")).toHaveLength(1);
    setMarketFailure(false);
    await runMonitor();
    expect(repo.riskEvents().filter((e) => e.type === "MARKET_DATA" && e.status !== "RESOLVED")).toHaveLength(0);
  });
});

describe("custom responses", () => {
  it("Approve half executes half the quantity", async () => {
    const r = await big();
    expect(r.approval?.options).toEqual(["Approve", "Approve half", "Reject"]);
    await applyDecision(r.approval!.id, "Approve half", "h");
    expect(repo.order(r.order.id)?.status).toBe("EXECUTED");
    expect(repo.holding("TCS")?.quantity).toBe(Math.floor(r.order.quantity / 2));
  });

  it("Sell position (price-drop) sells only because the human chose it; Acknowledge does not", async () => {
    await placeOrder({ symbol: "SBIN", type: "BUY", quantity: 20 });
    setShock("SBIN", 0.9);
    await runMonitor();
    const ap = repo.approvals().find((a) => a.kind === "PRICE_DROP")!;
    expect(ap.options).toEqual(["Acknowledge", "Sell position"]);
    await applyDecision(ap.id, "Sell position", "h");
    expect(repo.holding("SBIN")).toBeUndefined();
    expect(repo.orders().some((o) => o.symbol === "SBIN" && o.type === "SELL" && o.status === "EXECUTED")).toBe(true);
  });

  it("Resume trading / Keep paused map to the pause decision", async () => {
    for (const s of ["RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "AXISBANK", "WIPRO"]) await placeOrder({ symbol: s, type: "BUY", quantity: qtyFor(s, 48_000) });
    for (const h of repo.holdings()) setShock(h.symbol, 0.7);
    await runMonitor();
    const ap = repo.approvals().find((a) => a.kind === "RESUME_TRADING")!;
    expect(ap.options).toEqual(["Resume trading", "Keep paused"]);
    await applyDecision(ap.id, "Keep paused", "h");
    expect(repo.wallet().tradingPaused).toBe(true);
  });
});
