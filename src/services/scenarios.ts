/** Demo scenarios. Each one drives the real trading / risk / M91 logic; nothing here is a fake UI alert. */
import { SYMBOLS } from "@/config/stocks";
import { AppError } from "@/lib/errors";
import { toPaise } from "@/lib/money";
import { mockRespond, getM91 } from "@/services/m91";
import { runMonitor, runMaintenance } from "@/services/monitor";
import { clearShocks, getQuote, setMarketFailure, setShock } from "@/services/market";
import { acceptProposal } from "@/services/ai";
import { repo } from "@/services/database";
import { computePortfolio } from "@/services/portfolio";
import { applyDecision, placeOrder } from "@/services/trading";
import { createPriceAlert } from "@/services/alerts";

export const SCENARIOS = [
  { id: "normal-trade", title: "Normal trade", description: "Buys a small position (below every limit). Executes immediately." },
  { id: "high-value-trade", title: "High-value trade requiring approval", description: "Buys about INR 80,000 of TCS. Pauses as PENDING_APPROVAL and asks a human through M91." },
  { id: "ai-high-risk-trade", title: "AI-generated high-risk trade", description: "The assistant proposes a trade; it is submitted and held for human approval." },
  { id: "price-drop", title: "Sudden stock price drop", description: "Applies a -8% shock to a held stock (buying a small position first if needed) and raises a risk event." },
  { id: "portfolio-loss", title: "Portfolio loss threshold", description: "Builds positions then shocks them -20%; daily loss passes the limit, trading pauses, M91 is asked." },
  { id: "market-data-failure", title: "Market data failure", description: "Marks market data stale: trades are blocked and a system risk event is raised." },
  { id: "approval-timeout", title: "Approval timeout", description: "Creates a pending approval and ages it past its expiry; it expires and never executes." },
  { id: "duplicate-response", title: "Duplicate human response", description: "Creates an approval, answers it twice; the second response cannot execute again." },
  { id: "price-alert", title: "Price target alert", description: "Sets a buy target ~3% below WIPRO, then moves the price down to hit it. M91 alerts you with a one-tap Buy response." },
  { id: "restore", title: "Restore market data", description: "Clears all shocks and failures so trading and monitoring recover." },
] as const;
export type ScenarioId = (typeof SCENARIOS)[number]["id"];

const px = (s: string) => getQuote(s).price;
const qtyFor = (symbol: string, inr: number) => Math.max(1, Math.floor(toPaise(inr) / px(symbol)));

async function ensureHolding(symbol: string, minInr: number) {
  const have = (repo.holding(symbol)?.quantity ?? 0) * px(symbol);
  if (have < toPaise(minInr)) await placeOrder({ symbol, type: "BUY", quantity: qtyFor(symbol, minInr), source: "MANUAL", idempotencyKey: `scn-${symbol}-${Date.now()}` });
}

export async function runScenario(id: string): Promise<{ message: string; approvalId?: string }> {
  const sc = SCENARIOS.find((s) => s.id === id);
  if (!sc) throw new AppError("UNKNOWN_SCENARIO", "Unknown scenario.", 404);
  const key = () => `scn-${id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  switch (sc.id) {
    case "normal-trade": {
      const r = await placeOrder({ symbol: "ITC", type: "BUY", quantity: qtyFor("ITC", 10_000), idempotencyKey: key() });
      return { message: `Order ${r.order.id} is ${r.order.status}.` };
    }
    case "high-value-trade": {
      const r = await placeOrder({ symbol: "TCS", type: "BUY", quantity: qtyFor("TCS", 80_000), idempotencyKey: key(), forceApproval: true });
      return { message: `Order ${r.order.id} is ${r.order.status}. ${r.approval ? `Approval ${r.approval.id}: delivery ${r.approval.deliveryStatus}.` : ""}`, approvalId: r.approval?.id };
    }
    case "ai-high-risk-trade": {
      const symbol = "INFY";
      const price = px(symbol);
      const proposal = acceptProposal({ symbol, action: "BUY", quantity: Math.max(1, Math.floor(toPaise(30_000) / price)), riskLevel: "HIGH", explanation: "Demo scenario: simulated AI idea rated HIGH risk by the model; the deterministic risk engine still decides." });
      if (!proposal) throw new AppError("INVALID_PROPOSAL", "Proposal failed validation.", 422);
      const r = await placeOrder({ proposalId: proposal.id });
      return { message: `AI proposal submitted as order ${r.order.id}: ${r.order.status}.`, approvalId: r.approval?.id };
    }
    case "price-drop": {
      await ensureHolding("SBIN", 20_000);
      setShock("SBIN", 0.92);
      await runMonitor();
      return { message: "SBIN shocked -8%. Risk event created; no automatic sale is made." };
    }
    case "portfolio-loss": {
      const targets = ["RELIANCE", "TCS", "HDFCBANK", "ICICIBANK", "AXISBANK", "WIPRO"];
      for (const s of targets) {
        if (computePortfolio().holdingsValue >= toPaise(330_000)) break;
        await ensureHolding(s, 48_000);
      }
      for (const s of repo.holdings()) setShock(s.symbol, 0.8);
      await runMonitor();
      return { message: "Held stocks shocked -20%. Daily loss passed the threshold: trading paused and M91 asked to review." };
    }
    case "market-data-failure": {
      setMarketFailure(true);
      await runMonitor();
      return { message: "Market data marked stale. Trades are blocked until you run 'Restore market data'." };
    }
    case "approval-timeout": {
      const r = await placeOrder({ symbol: "RELIANCE", type: "BUY", quantity: qtyFor("RELIANCE", 70_000), idempotencyKey: key(), forceApproval: true });
      if (!r.approval) return { message: "Trade did not need approval." };
      const a = repo.approval(r.approval.id)!;
      repo.saveApproval({ ...a, expiresAt: new Date(Date.now() - 1000).toISOString() });
      await runMaintenance();
      return { message: `Approval ${a.id} aged past expiry and was expired by the server; order is ${repo.order(r.order.id)?.status}.`, approvalId: a.id };
    }
    case "duplicate-response": {
      const r = await placeOrder({ symbol: "AXISBANK", type: "BUY", quantity: qtyFor("AXISBANK", 60_000), idempotencyKey: key(), forceApproval: true });
      if (!r.approval) return { message: "Trade did not need approval." };
      if (getM91().mode !== "mock") return { message: `Approval ${r.approval.id} is waiting for a real human in M91. Answer it twice in the app to see the duplicate ignored.`, approvalId: r.approval.id };
      mockRespond(r.approval.customId, "Approve");
      const first = await applyDecision(r.approval.id, "Approve", "mock-human");
      const second = await applyDecision(r.approval.id, "Approve", "mock-human");
      return { message: `First response: ${first.result} (order ${repo.order(r.order.id)?.status}). Second response: ${second.result}. The trade executed once.`, approvalId: r.approval.id };
    }
    case "price-alert": {
      const price = px("WIPRO");
      createPriceAlert({ symbol: "WIPRO", direction: "BELOW", targetPrice: Math.round(price * 0.97), side: "BUY", quantity: 10 });
      setShock("WIPRO", 0.95);
      await runMaintenance();
      return { message: "Alert set at about -3% and WIPRO then dropped 5%: the target was hit and M91 was asked to alert you." };
    }
    case "restore": {
      clearShocks();
      setMarketFailure(false);
      await runMonitor();
      return { message: "Market data restored." };
    }
  }
}
export { SYMBOLS };
