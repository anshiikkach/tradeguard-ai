import { describe, expect, it } from "vitest";
import { evaluateMonitor, evaluateTrade, type TradeRiskInput } from "@/services/risk";
import { defaultSettings } from "@/services/database";
import { toPaise } from "@/lib/money";

const base = (o: Partial<TradeRiskInput> = {}): TradeRiskInput => ({
  type: "BUY",
  symbol: "TCS",
  quantity: 10,
  price: toPaise(1000),
  source: "MANUAL",
  tradingPaused: false,
  cash: toPaise(1_000_000),
  heldQuantity: 0,
  heldValue: 0,
  portfolioValue: toPaise(1_000_000),
  stale: false,
  settings: { ...defaultSettings(), manualApproval: true },
  ...o,
});

describe("risk engine", () => {
  it("allows a small trade", () => {
    const r = evaluateTrade(base());
    expect(r.approvalCodes).toEqual([]);
    expect(r.level).toBe("LOW");
  });
  it("detects a high-value trade (> INR 50,000)", () => {
    const r = evaluateTrade(base({ quantity: 80 }));
    expect(r.approvalCodes).toContain("HIGH_VALUE");
    expect(["HIGH", "CRITICAL"]).toContain(r.level);
  });
  it("manual high-value trades need no approval by default (order-panel trades execute immediately)", () => {
    const r = evaluateTrade(base({ quantity: 80, settings: defaultSettings() }));
    expect(r.approvalCodes).toEqual([]);
    expect(r.reasons.join(" ")).toContain("no approval needed");
    expect(evaluateTrade(base({ quantity: 80, source: "AI", settings: defaultSettings() })).approvalCodes).toContain("HIGH_VALUE");
  });
  it("does not flag exactly the threshold", () => {
    expect(evaluateTrade(base({ quantity: 50 })).approvalCodes).not.toContain("HIGH_VALUE");
  });
  it("detects portfolio concentration above 30%", () => {
    const s = { ...defaultSettings(), manualApproval: true, highValueThreshold: toPaise(10_000_000) };
    const r = evaluateTrade(base({ quantity: 350, settings: s }));
    expect(r.approvalCodes).toEqual(["CONCENTRATION"]);
  });
  it("requires approval for an AI trade above the AI limit or self-rated HIGH", () => {
    expect(evaluateTrade(base({ source: "AI", quantity: 30 })).approvalCodes).toContain("AI_TRADE");
    expect(evaluateTrade(base({ source: "AI", quantity: 1, aiRiskLevel: "HIGH" })).approvalCodes).toContain("AI_TRADE");
    expect(evaluateTrade(base({ source: "AI", quantity: 1, aiRiskLevel: "LOW" })).approvalCodes).toEqual([]);
  });
  it("a granted exception covers only its own rule", () => {
    const r = evaluateTrade(base({ quantity: 80, tradingPaused: false, grantedExceptions: ["HIGH_VALUE"] }));
    expect(r.approvalCodes).toEqual([]);
    expect(evaluateTrade(base({ quantity: 80, tradingPaused: true, grantedExceptions: ["HIGH_VALUE"] })).blocked?.code).toBe("TRADING_PAUSED");
  });
  it("monitor: daily loss, price drop, stale data", () => {
    const s = defaultSettings();
    const m = (o = {}) => ({ settings: s, date: "2026-01-01", stale: false, dailyPnl: 0, portfolioValue: toPaise(1_000_000), holdings: [], ...o });
    const loss = evaluateMonitor(m({ dailyPnl: -toPaise(60_000) })).find((e) => e.type === "PORTFOLIO_LOSS");
    expect(loss?.active).toBe(true);
    const drop = evaluateMonitor(m({ holdings: [{ symbol: "SBIN", quantity: 10, price: 9200, prevClose: 10000 }] })).find((e) => e.type === "PRICE_DROP");
    expect(drop?.active).toBe(true);
    expect(evaluateMonitor(m({ stale: true })).some((e) => e.type === "MARKET_DATA" && e.active)).toBe(true);
    expect(evaluateMonitor(m({ stale: true })).length).toBe(1);
  });
});
