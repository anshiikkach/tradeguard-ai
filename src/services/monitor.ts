/**
 * Request-driven risk monitor (rules 3, 4, 6). Runs whenever the app serves state; there is no background worker.
 * Continuous monitoring therefore needs the app (or a scheduler hitting /api/approvals) to be running.
 */
import { getStore, repo } from "@/services/database";
import { createApprovalRecord, deliverApproval } from "@/services/approvals";
import { getQuote, isMarketFailing } from "@/services/market";
import { computePortfolio } from "@/services/portfolio";
import { evaluateMonitor } from "@/services/risk";
import { expireDueApprovals, syncApprovals } from "@/services/trading";
import { checkPriceAlerts } from "@/services/alerts";
import { checkConditionalOrders } from "@/services/conditional";
import { newId, nowIso } from "@/lib/util";
import type { RiskEvent } from "@/types";

export async function runMonitor(): Promise<void> {
  const settings = repo.settings();
  if (!settings.monitorEnabled) return;
  const store = getStore();
  const p = computePortfolio();
  const desired = evaluateMonitor({
    settings,
    date: nowIso().slice(0, 10),
    stale: isMarketFailing(),
    dailyPnl: p.dailyPnl,
    portfolioValue: p.totalValue,
    holdings: p.holdings.map((h) => ({ symbol: h.symbol, quantity: h.quantity, price: getQuote(h.symbol).price, prevClose: h.prevClose })),
  });

  const toDeliver: { id: string; severity: RiskEvent["severity"] }[] = [];
  store.tx(() => {
    const events = repo.riskEvents();
    for (const d of desired) {
      // MARKET_DATA can recur after recovery; date-keyed events must not re-open the same day.
      const existing = events.find((e) => e.dedupKey === d.dedupKey && (d.type !== "MARKET_DATA" || e.status !== "RESOLVED"));
      if (d.active && !existing) {
        const ev: RiskEvent = {
          id: newId("rsk"),
          type: d.type,
          severity: d.severity,
          symbol: d.symbol,
          description: d.description,
          status: "OPEN",
          dedupKey: d.dedupKey,
          createdAt: nowIso(),
        };
        const kind = d.type === "PORTFOLIO_LOSS" ? "RESUME_TRADING" : d.type === "PRICE_DROP" ? "PRICE_DROP" : "MARKET_DATA";
        const a = createApprovalRecord({
          kind,
          riskEventId: ev.id,
          symbol: d.symbol,
          riskReason: d.description,
          title:
            d.type === "PORTFOLIO_LOSS"
              ? "Daily loss limit reached: review and decide whether to resume trading"
              : d.type === "PRICE_DROP"
                ? `Sudden price drop in ${d.symbol}: please review`
                : "Market data unavailable: trading blocked",
        });
        ev.approvalId = a.id;
        repo.saveRiskEvent(ev);
        repo.log("RISK_EVENT", `${d.type}: ${d.description}`, ev.id);
        if (d.type === "PORTFOLIO_LOSS") {
          const w = repo.wallet();
          w.tradingPaused = true;
          w.pauseReason = d.description;
          repo.saveWallet(w);
          repo.log("TRADING_PAUSED", "New trading paused by the portfolio loss rule", ev.id);
        }
        toDeliver.push({ id: a.id, severity: d.severity });
      } else if (!d.active && existing && existing.status !== "RESOLVED" && d.type !== "PORTFOLIO_LOSS") {
        repo.saveRiskEvent({ ...existing, status: "RESOLVED", resolvedAt: nowIso() });
        repo.log("RISK_RESOLVED", `${d.type}${d.symbol ? " " + d.symbol : ""} condition cleared`, existing.id);
      }
    }
  });
  for (const t of toDeliver) await deliverApproval(t.id, t.severity);
}

/** Everything that must happen before state is shown or a decision is evaluated. */
export async function runMaintenance(): Promise<void> {
  await expireDueApprovals();
  await syncApprovals();
  await runMonitor();
  await checkPriceAlerts();
  await checkConditionalOrders();
}
