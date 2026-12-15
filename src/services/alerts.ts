/** Price-target alerts: "tell me (via M91) when a stock reaches the price I care about". Alerts only; never trades on their own. */
import { AppError } from "@/lib/errors";
import { formatInr } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { stockDef } from "@/config/stocks";
import { createApprovalRecord, deliverApproval } from "@/services/approvals";
import { getStore, repo } from "@/services/database";
import { getQuote } from "@/services/market";
import type { PriceAlert, TradeType } from "@/types";

const MAX_ACTIVE = 50;

export interface CreateAlertInput {
  symbol: string;
  direction: "BELOW" | "ABOVE";
  targetPrice: number; // paise
  side: TradeType;
  quantity?: number;
}

export function createPriceAlert(i: CreateAlertInput): PriceAlert {
  if (!stockDef(i.symbol)) throw new AppError("UNKNOWN_SYMBOL", "Unknown stock symbol.", 404);
  if (!Number.isInteger(i.targetPrice) || i.targetPrice <= 0) throw new AppError("INVALID_PRICE", "Target price must be greater than zero.", 422);
  if (i.quantity !== undefined && (!Number.isInteger(i.quantity) || i.quantity <= 0 || i.quantity > 1_000_000)) throw new AppError("INVALID_QUANTITY", "Quantity must be a positive whole number.", 422);
  const price = getQuote(i.symbol).price;
  if (i.direction === "BELOW" && price <= i.targetPrice) throw new AppError("ALREADY_HIT", `${i.symbol} is already at ${formatInr(price)}, which is at or below your target ${formatInr(i.targetPrice)}.`, 422);
  if (i.direction === "ABOVE" && price >= i.targetPrice) throw new AppError("ALREADY_HIT", `${i.symbol} is already at ${formatInr(price)}, which is at or above your target ${formatInr(i.targetPrice)}.`, 422);
  return getStore().tx(() => {
    if (repo.priceAlerts().filter((a) => a.status === "ACTIVE").length >= MAX_ACTIVE) throw new AppError("TOO_MANY_ALERTS", `You can have at most ${MAX_ACTIVE} active alerts.`, 409);
    const a: PriceAlert = { id: newId("pal"), ...i, status: "ACTIVE", createdAt: nowIso(), priceAtCreation: price };
    repo.savePriceAlert(a);
    repo.log("PRICE_ALERT_SET", `Alert set: ${i.symbol} ${i.direction === "BELOW" ? "<=" : ">="} ${formatInr(i.targetPrice)} (${i.side})`, a.id);
    return a;
  });
}

export function cancelPriceAlert(id: string): PriceAlert {
  const a = repo.priceAlert(id);
  if (!a) throw new AppError("NOT_FOUND", "Alert not found.", 404);
  if (a.status !== "ACTIVE") throw new AppError("NOT_ACTIVE", `Alert is already ${a.status}.`, 409);
  const c = { ...a, status: "CANCELLED" as const };
  repo.savePriceAlert(c);
  repo.log("PRICE_ALERT_CANCELLED", `Alert cancelled for ${a.symbol}`, a.id);
  return c;
}

/** Fires each active alert at most once (status flips to TRIGGERED inside the same transaction that creates the M91 request). */
export async function checkPriceAlerts(): Promise<number> {
  const active = repo.priceAlerts().filter((a) => a.status === "ACTIVE");
  if (active.length === 0) return 0;
  const toSend: string[] = [];
  getStore().tx(() => {
    for (const a of active) {
      const q = getQuote(a.symbol);
      if (q.stale) continue; // never fire on stale data
      const hit = a.direction === "BELOW" ? q.price <= a.targetPrice : q.price >= a.targetPrice;
      if (!hit) continue;
      const verb = a.direction === "BELOW" ? "fell to" : "rose to";
      const ap = createApprovalRecord({
        kind: "PRICE_ALERT",
        title: `${a.symbol} ${verb} ${formatInr(q.price)} (your target ${formatInr(a.targetPrice)})`,
        riskReason: `Price target reached: ${a.symbol} is ${formatInr(q.price)} (simulated), you wanted to ${a.side === "BUY" ? "buy" : "sell"} at ${a.direction === "BELOW" ? "or below" : "or above"} ${formatInr(a.targetPrice)}.`,
        symbol: a.symbol,
        tradeType: a.side,
        quantity: a.quantity,
        tradeValue: a.quantity ? a.quantity * q.price : undefined,
        approvedPrice: q.price,
      });
      repo.savePriceAlert({ ...a, status: "TRIGGERED", triggeredAt: nowIso(), triggeredPrice: q.price, approvalId: ap.id });
      repo.log("PRICE_ALERT_TRIGGERED", `${a.symbol} hit ${formatInr(q.price)} (target ${formatInr(a.targetPrice)})`, a.id);
      toSend.push(ap.id);
    }
  });
  for (const id of toSend) await deliverApproval(id, "MEDIUM");
  return toSend.length;
}
