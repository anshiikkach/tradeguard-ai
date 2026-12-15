/** Limit and stop-loss orders: rest until the trigger price is reached, then execute at market through the normal trading engine. */
import { AppError } from "@/lib/errors";
import { formatInr } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { getStore, repo } from "@/services/database";
import { getQuote } from "@/services/market";
import { placeOrder } from "@/services/trading";
import type { ConditionalOrder, TradeType } from "@/types";

const MAX_OPEN = 50;

export interface ConditionalInput {
  symbol: string;
  side: TradeType;
  orderType: "LIMIT" | "STOP_LOSS";
  triggerPrice: number;
  quantity: number;
}

export function createConditionalOrder(i: ConditionalInput): ConditionalOrder {
  const symbol = i.symbol.toUpperCase();
  const q = getQuote(symbol);
  if (!Number.isInteger(i.quantity) || i.quantity <= 0) throw new AppError("INVALID_QUANTITY", "Quantity must be a whole number above zero.", 422);
  if (!Number.isInteger(i.triggerPrice) || i.triggerPrice <= 0) throw new AppError("INVALID_PRICE", "Trigger price must be above zero.", 422);
  if (i.orderType === "STOP_LOSS" && i.side !== "SELL") throw new AppError("INVALID_ORDER", "Stop-loss orders are for selling a holding.", 422);
  // BUY limit waits for a lower price; SELL limit waits for a higher price; stop-loss waits for a fall.
  const direction = i.orderType === "STOP_LOSS" ? "BELOW" : i.side === "BUY" ? "BELOW" : "ABOVE";
  if (direction === "BELOW" && i.triggerPrice >= q.price) {
    throw new AppError("WOULD_EXECUTE_NOW", `Trigger must be below the current price ${formatInr(q.price)}. To trade at the current price, place a market order.`, 422);
  }
  if (direction === "ABOVE" && i.triggerPrice <= q.price) {
    throw new AppError("WOULD_EXECUTE_NOW", `A sell limit must be above the current price ${formatInr(q.price)}. To sell now, place a market order.`, 422);
  }
  const store = getStore();
  return store.tx(() => {
    const open = repo.conditionalOrders().filter((o) => o.status === "OPEN");
    if (open.length >= MAX_OPEN) throw new AppError("TOO_MANY_ORDERS", `You can have at most ${MAX_OPEN} open orders.`, 422);
    if (i.side === "SELL") {
      const held = repo.holding(symbol)?.quantity ?? 0;
      const reserved = open.filter((o) => o.symbol === symbol && o.side === "SELL").reduce((s, o) => s + o.quantity, 0);
      if (i.quantity + reserved > held) throw new AppError("INSUFFICIENT_HOLDINGS", `You hold ${held} ${symbol}${reserved ? ` and ${reserved} are already in open sell orders` : ""}.`, 422);
    }
    const o: ConditionalOrder = {
      id: newId("cord"),
      symbol,
      side: i.side,
      orderType: i.orderType,
      direction,
      triggerPrice: i.triggerPrice,
      quantity: i.quantity,
      status: "OPEN",
      priceAtCreation: q.price,
      createdAt: nowIso(),
    };
    repo.saveConditionalOrder(o);
    repo.log("OPEN_ORDER_CREATED", `${i.orderType === "STOP_LOSS" ? "Stop-loss" : "Limit"} ${i.side} ${i.quantity} ${symbol} @ ${formatInr(i.triggerPrice)}`, o.id);
    return o;
  });
}

export function cancelConditionalOrder(id: string): ConditionalOrder {
  return getStore().tx(() => {
    const o = repo.conditionalOrder(id);
    if (!o) throw new AppError("NOT_FOUND", "Order not found.", 404);
    if (o.status !== "OPEN") throw new AppError("NOT_OPEN", `Order is already ${o.status}.`, 409);
    const c = { ...o, status: "CANCELLED" as const };
    repo.saveConditionalOrder(c);
    repo.log("OPEN_ORDER_CANCELLED", `Open order cancelled: ${o.side} ${o.quantity} ${o.symbol}`, o.id);
    return c;
  });
}

/** Fires each open order at most once, then hands it to the normal engine (funds, holdings, pause, stale-data checks all apply). */
export async function checkConditionalOrders(): Promise<number> {
  const open = repo.conditionalOrders().filter((o) => o.status === "OPEN");
  if (open.length === 0) return 0;
  const fire: ConditionalOrder[] = [];
  getStore().tx(() => {
    for (const o0 of open) {
      const o = repo.conditionalOrder(o0.id);
      if (!o || o.status !== "OPEN") continue;
      const q = getQuote(o.symbol);
      if (q.stale) continue;
      const hit = o.direction === "BELOW" ? q.price <= o.triggerPrice : q.price >= o.triggerPrice;
      if (!hit) continue;
      const t = { ...o, status: "TRIGGERED" as const, firedAt: nowIso(), firedPrice: q.price };
      repo.saveConditionalOrder(t); // claimed inside the transaction: no double fire
      fire.push(t);
    }
  });
  for (const o of fire) {
    try {
      const r = await placeOrder({ symbol: o.symbol, type: o.side, quantity: o.quantity, source: "MANUAL", idempotencyKey: `cond:${o.id}` });
      const done: ConditionalOrder = { ...o, resultOrderId: r.order.id, resultStatus: r.order.status, failureReason: r.order.failureReason };
      if (r.order.status === "FAILED" || r.order.status === "REJECTED") done.status = "FAILED";
      repo.saveConditionalOrder(done);
      repo.log("OPEN_ORDER_TRIGGERED", `${o.orderType === "STOP_LOSS" ? "Stop-loss" : "Limit"} ${o.side} ${o.quantity} ${o.symbol} triggered at ${formatInr(o.firedPrice ?? 0)}: ${r.order.status}`, o.id);
    } catch (e) {
      repo.saveConditionalOrder({ ...o, status: "FAILED", failureReason: e instanceof AppError ? e.message : "Execution failed." });
      repo.log("OPEN_ORDER_FAILED", `Open order for ${o.symbol} could not execute: ${e instanceof AppError ? e.message : "error"}`, o.id);
    }
  }
  return fire.length;
}
