/** Trading engine: order lifecycle, execution, human-decision processing, expiry. */
import { appEnv } from "@/config/env";
import { stockDef } from "@/config/stocks";
import { AppError } from "@/lib/errors";
import { formatInr } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { classify, closeAlert, createApprovalRecord, deliverApproval } from "@/services/approvals";
import { getStore, repo } from "@/services/database";
import { getM91 } from "@/services/m91";
import { getQuote, isMarketFailing, requireFreshQuote } from "@/services/market";
import { computePortfolio, recordSnapshot } from "@/services/portfolio";
import { evaluateTrade } from "@/services/risk";
import { estimateCharges } from "@/services/charges";
import type { ApprovalRequest, OrderSource, OrderStatus, RiskLevel, RuleCode, TradeOrder, TradeType } from "@/types";

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  CREATED: ["PENDING_APPROVAL", "EXECUTED", "FAILED", "CANCELLED"],
  PENDING_APPROVAL: ["APPROVED", "REJECTED", "EXPIRED", "CANCELLED", "FAILED"],
  APPROVED: ["EXECUTED", "FAILED", "EXPIRED"],
  REJECTED: [],
  EXECUTED: [],
  CANCELLED: [],
  EXPIRED: [],
  FAILED: [],
};

export function transition(o: TradeOrder, to: OrderStatus, note: string): TradeOrder {
  if (!TRANSITIONS[o.status].includes(to)) {
    throw new AppError("INVALID_TRANSITION", `Order ${o.id} cannot move from ${o.status} to ${to}.`, 409);
  }
  o.status = to;
  o.timeline.push({ at: nowIso(), status: to, note });
  repo.saveOrder(o);
  return o;
}

export interface PlaceOrderInput {
  symbol?: string;
  type?: TradeType;
  quantity?: number;
  source?: OrderSource;
  proposalId?: string;
  idempotencyKey?: string;
  /** Server-side only: rule exceptions already granted by a human decision (never set from request bodies). */
  preApproved?: RuleCode[];
  /** Server-side only (demo scenarios): treat this manual order as if approval for manual high-value trades were on. */
  forceApproval?: boolean;
}
export interface PlaceOrderResult {
  order: TradeOrder;
  approval?: ApprovalRequest;
  duplicate: boolean;
}

function riskContext(symbol: string, type: TradeType, qty: number, price: number, source: OrderSource, aiRiskLevel?: RiskLevel, granted?: RuleCode[], forceApproval = false) {
  const wallet = repo.wallet();
  const p = computePortfolio();
  const held = repo.holding(symbol);
  const q = getQuote(symbol);
  return {
    type,
    symbol,
    quantity: qty,
    price,
    source,
    aiRiskLevel,
    tradingPaused: wallet.tradingPaused,
    cash: wallet.availableBalance,
    heldQuantity: held?.quantity ?? 0,
    heldValue: (held?.quantity ?? 0) * q.price,
    portfolioValue: p.totalValue,
    stale: q.stale,
    settings: forceApproval ? { ...repo.settings(), manualApproval: true } : repo.settings(),
    grantedExceptions: granted,
  };
}

/** Apply a trade to wallet + holdings. MUST run inside a store transaction. */
function applyExecution(order: TradeOrder, price: number, granted: RuleCode[]): TradeOrder {
  const ctx = riskContext(order.symbol, order.type, order.quantity, price, order.source, undefined, granted);
  const risk = evaluateTrade(ctx);
  if (risk.blocked) {
    order.failureReason = risk.blocked.message;
    transition(order, "FAILED", `Execution blocked: ${risk.blocked.message}`);
    repo.log("ORDER_FAILED", `Order ${order.id} failed: ${risk.blocked.message}`, order.id);
    return order;
  }
  if (risk.approvalCodes.length) {
    const msg = `A rule that has no approval yet now applies (${risk.approvalCodes.join(", ")}). A new approval is required.`;
    order.failureReason = msg;
    transition(order, "FAILED", msg);
    repo.log("ORDER_FAILED", `Order ${order.id} failed: ${msg}`, order.id);
    return order;
  }
  const value = price * order.quantity;
  const charges = repo.settings().chargesEnabled ? estimateCharges(order.type, value).total : 0;
  const wallet = repo.wallet();
  const held = repo.holding(order.symbol);
  if (order.type === "BUY") {
    if (value + charges > wallet.availableBalance) throw new AppError("INSUFFICIENT_FUNDS", "Insufficient virtual balance (including charges).", 422);
    wallet.availableBalance -= value + charges;
    repo.saveHolding({
      id: order.symbol,
      symbol: order.symbol,
      quantity: (held?.quantity ?? 0) + order.quantity,
      totalCost: (held?.totalCost ?? 0) + value + charges,
      updatedAt: nowIso(),
    });
  } else {
    if (!held || order.quantity > held.quantity) throw new AppError("INSUFFICIENT_HOLDINGS", "Insufficient holdings.", 422);
    const costRemoved = order.quantity === held.quantity ? held.totalCost : Math.round((held.totalCost * order.quantity) / held.quantity);
    order.realizedPnl = value - charges - costRemoved;
    wallet.availableBalance += value - charges;
    repo.saveHolding({ ...held, quantity: held.quantity - order.quantity, totalCost: held.totalCost - costRemoved, updatedAt: nowIso() });
  }
  if (wallet.availableBalance < 0) throw new AppError("NEGATIVE_BALANCE", "Balance would become negative.", 500);
  repo.saveWallet(wallet);
  order.executionPrice = price;
  order.charges = charges || undefined;
  order.totalValue = value;
  order.executedAt = nowIso();
  transition(order, "EXECUTED", `Executed ${order.type} ${order.quantity} ${order.symbol} @ ${formatInr(price)}`);
  repo.log("ORDER_EXECUTED", `${order.type} ${order.quantity} ${order.symbol} @ ${formatInr(price)} (paper trade)`, order.id);
  return order;
}

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const store = getStore();
  const key = input.idempotencyKey ?? (input.proposalId ? `proposal:${input.proposalId}` : undefined);

  const outcome = store.tx((): PlaceOrderResult => {
    if (key) {
      const existingId = store.get<string>("idem", key);
      if (existingId) {
        const o = repo.order(existingId)!;
        return { order: o, approval: o.approvalId ? repo.approval(o.approvalId) : undefined, duplicate: true };
      }
    }
    let { symbol, type, quantity } = input;
    let source: OrderSource = input.source ?? "MANUAL";
    let aiRisk: RiskLevel | undefined;
    if (input.proposalId) {
      const p = repo.proposal(input.proposalId);
      if (!p) throw new AppError("PROPOSAL_NOT_FOUND", "AI proposal not found or expired.", 404);
      symbol = p.symbol;
      type = p.action;
      quantity = p.quantity;
      source = "AI";
      aiRisk = p.riskLevel;
    }
    if (!symbol || !stockDef(symbol)) throw new AppError("UNKNOWN_SYMBOL", "Unknown stock symbol.", 404);
    if (type !== "BUY" && type !== "SELL") throw new AppError("INVALID_TYPE", "Trade type must be BUY or SELL.", 422);
    if (!Number.isInteger(quantity) || (quantity as number) <= 0 || (quantity as number) > 1_000_000) {
      throw new AppError("INVALID_QUANTITY", "Quantity must be a positive whole number.", 422);
    }

    let quote;
    try {
      quote = requireFreshQuote(symbol);
    } catch (e) {
      repo.log("TRADE_BLOCKED", `Trade on ${symbol} blocked: market data unavailable`, symbol);
      throw e;
    }
    const risk = evaluateTrade({ ...riskContext(symbol, type, quantity as number, quote.price, source, aiRisk, input.preApproved, input.forceApproval) });
    if (risk.blocked) {
      repo.log("TRADE_BLOCKED", `${type} ${quantity} ${symbol} blocked: ${risk.blocked.message}`, symbol);
      throw new AppError(risk.blocked.code, risk.blocked.message, risk.blocked.code === "MARKET_DATA_UNAVAILABLE" ? 503 : 409);
    }

    const t = nowIso();
    const order: TradeOrder = {
      id: newId("ord"),
      symbol,
      type,
      quantity: quantity as number,
      requestedPrice: quote.price,
      totalValue: quote.price * (quantity as number),
      status: "CREATED",
      riskLevel: risk.level,
      riskReasons: risk.reasons,
      source,
      proposalId: input.proposalId,
      idempotencyKey: key,
      createdAt: t,
      updatedAt: t,
      timeline: [{ at: t, status: "CREATED", note: `${source} order created: ${type} ${quantity} ${symbol} @ ${formatInr(quote.price)}` }],
    };
    repo.saveOrder(order);
    if (key) store.put("idem", key, order.id);
    repo.log("ORDER_CREATED", `${source} ${type} ${quantity} ${symbol} created (risk ${risk.level})`, order.id);

    if (!risk.approvalCodes.length) {
      applyExecution(order, quote.price, input.preApproved ?? []);
      return { order, duplicate: false };
    }
    const approval = createApprovalRecord({
      kind: "TRADE",
      orderId: order.id,
      title: `Approve ${type} ${quantity} ${symbol} (${formatInr(order.totalValue)})`,
      riskReason: risk.reasons.join(" "),
      symbol,
      tradeType: type,
      quantity: quantity as number,
      tradeValue: order.totalValue,
      approvedPrice: quote.price,
      exceptions: risk.approvalCodes,
    });
    order.approvalId = approval.id;
    transition(order, "PENDING_APPROVAL", `Risk engine requires human approval: ${risk.approvalCodes.join(", ")}`);
    return { order, approval, duplicate: false };
  });

  if (outcome.duplicate) return outcome;
  recordSnapshot();
  if (outcome.approval) {
    outcome.approval = await deliverApproval(outcome.approval.id, outcome.order.riskLevel);
  }
  return outcome;
}

export async function cancelOrder(orderId: string): Promise<TradeOrder> {
  const store = getStore();
  const approval = store.tx(() => {
    const o = repo.order(orderId);
    if (!o) throw new AppError("NOT_FOUND", "Order not found.", 404);
    if (o.status !== "PENDING_APPROVAL") throw new AppError("NOT_CANCELLABLE", `Only orders pending approval can be cancelled (this one is ${o.status}).`, 409);
    transition(o, "CANCELLED", "Cancelled by the owner before a human decision.");
    const a = o.approvalId ? repo.approval(o.approvalId) : undefined;
    if (a && a.status === "PENDING") {
      a.status = "CANCELLED";
      a.respondedAt = nowIso();
      repo.saveApproval(a);
    }
    repo.log("ORDER_CANCELLED", `Order ${o.id} cancelled`, o.id);
    return a;
  });
  if (approval) await closeAlert(approval);
  return repo.order(orderId)!;
}

export interface DecisionResult {
  result: "applied" | "duplicate" | "expired" | "ignored" | "reapproval";
  detail: string;
  approval: ApprovalRequest;
  newApproval?: ApprovalRequest;
}

function expireApprovalTx(a: ApprovalRequest, note: string) {
  a.status = "EXPIRED";
  a.note = note;
  a.respondedAt = nowIso();
  repo.saveApproval(a);
  if (a.orderId) {
    const o = repo.order(a.orderId);
    if (o && (o.status === "PENDING_APPROVAL" || o.status === "APPROVED")) transition(o, "EXPIRED", note);
  }
  repo.log("APPROVAL_EXPIRED", `${a.title}: ${note}`, a.id);
}

/**
 * Apply a human response to an approval request. Safe to call repeatedly: only a PENDING, unexpired request
 * is ever changed, so duplicate callbacks/polls cannot execute a trade twice.
 */
export async function applyDecision(approvalId: string, label: string | null, responder?: string): Promise<DecisionResult> {
  const store = getStore();
  const post: { sellSymbol?: string; act?: { symbol: string; type: TradeType; quantity: number } } = {};

  const res = store.tx((): DecisionResult => {
    const a = repo.approval(approvalId);
    if (!a) throw new AppError("NOT_FOUND", "Approval request not found.", 404);
    if (a.status !== "PENDING") {
      repo.log("DUPLICATE_RESPONSE", `Duplicate response ignored for ${a.id} (already ${a.status})`, a.id);
      return { result: "duplicate", detail: `Already ${a.status}; response ignored.`, approval: a };
    }
    if (Date.now() > new Date(a.expiresAt).getTime()) {
      expireApprovalTx(a, "Expired before a human responded. Timeout is never treated as approval.");
      return { result: "expired", detail: "Approval had expired.", approval: repo.approval(a.id)! };
    }
    const allowed = appEnv().m91AuthorizedResponders;
    if (allowed.length && (!responder || !allowed.includes(responder))) {
      repo.log("UNAUTHORIZED_RESPONSE", `Response from an unauthorized responder ignored for ${a.id}`, a.id);
      return { result: "ignored", detail: "Responder is not authorized.", approval: a };
    }
    const d = classify(a.kind, label, a);
    if (!d) {
      repo.log("INVALID_RESPONSE", `Unknown decision label ignored for ${a.id}`, a.id);
      return { result: "ignored", detail: "Unknown decision; request remains pending.", approval: a };
    }
    a.decision = label ?? undefined;
    a.responder = responder;
    a.respondedAt = nowIso();

    if (a.kind === "TRADE") {
      const o = repo.order(a.orderId!)!;
      if (d === "APPROVE_HALF") {
        const half = Math.max(1, Math.floor(o.quantity / 2));
        o.quantity = half;
        o.totalValue = o.requestedPrice * half;
        a.quantity = half;
        a.tradeValue = o.totalValue;
        a.note = `Human approved half size (${half} shares).`;
        o.timeline.push({ at: nowIso(), status: "NOTE", note: `Human chose "Approve half": quantity reduced to ${half}.` });
      }
      if (d === "REJECT") {
        a.status = "REJECTED";
        repo.saveApproval(a);
        transition(o, "REJECTED", "Rejected by a human via M91. The trade will not execute.");
        repo.log("APPROVAL_REJECTED", `${a.title} rejected`, a.id);
        return { result: "applied", detail: "Trade rejected.", approval: a };
      }
      a.status = "APPROVED";
      repo.saveApproval(a);
      transition(o, "APPROVED", "Approved by a human via M91. Revalidating before execution.");
      repo.log("APPROVAL_APPROVED", `${a.title} approved`, a.id);

      const quote = getQuote(o.symbol);
      if (quote.stale) {
        o.failureReason = "Market data unavailable at execution time.";
        transition(o, "FAILED", o.failureReason);
        return { result: "applied", detail: o.failureReason, approval: a };
      }
      const movePct = (Math.abs(quote.price - (a.approvedPrice ?? quote.price)) / (a.approvedPrice ?? quote.price)) * 100;
      if (movePct > repo.settings().priceMoveTolerancePct) {
        const note = `Price moved ${movePct.toFixed(2)}% since approval request; original approval voided and a new one requested.`;
        a.status = "EXPIRED";
        a.note = note;
        repo.saveApproval(a);
        transition(o, "EXPIRED", note);
        // New order + approval at the current price (the approval authorizes only the specific trade it showed).
        const t = nowIso();
        const n: TradeOrder = {
          ...o,
          id: newId("ord"),
          requestedPrice: quote.price,
          totalValue: quote.price * o.quantity,
          status: "CREATED",
          approvalId: undefined,
          executionPrice: undefined,
          executedAt: undefined,
          idempotencyKey: undefined,
          createdAt: t,
          updatedAt: t,
          timeline: [{ at: t, status: "CREATED", note: `Re-created after price moved ${movePct.toFixed(2)}% (replaces ${o.id})` }],
        };
        repo.saveOrder(n);
        const na = createApprovalRecord({
          kind: "TRADE",
          orderId: n.id,
          title: `Re-approve ${n.type} ${n.quantity} ${n.symbol} (${formatInr(n.totalValue)})`,
          riskReason: `${note} ${o.riskReasons.join(" ")}`,
          symbol: n.symbol,
          tradeType: n.type,
          quantity: n.quantity,
          tradeValue: n.totalValue,
          approvedPrice: quote.price,
          exceptions: a.exceptions,
        });
        n.approvalId = na.id;
        transition(n, "PENDING_APPROVAL", "Awaiting a fresh human approval at the new price.");
        a.supersededBy = na.id;
        repo.saveApproval(a);
        return { result: "reapproval", detail: note, approval: a, newApproval: na };
      }
      applyExecution(o, quote.price, a.exceptions);
      return { result: "applied", detail: `Order ${o.status}.`, approval: a };
    }

    if (a.kind === "RESUME_TRADING") {
      const ev = a.riskEventId ? repo.riskEvent(a.riskEventId) : undefined;
      if (d === "REJECT") {
        a.status = "REJECTED";
        repo.saveApproval(a);
        repo.log("APPROVAL_REJECTED", "Resume trading rejected; trading stays paused", a.id);
        return { result: "applied", detail: "Trading stays paused.", approval: a };
      }
      if (isMarketFailing()) {
        a.status = "EXPIRED";
        a.note = "Policy validation failed: market data is stale, trading stays paused.";
        repo.saveApproval(a);
        return { result: "applied", detail: a.note, approval: a };
      }
      const w = repo.wallet();
      w.tradingPaused = false;
      w.pauseReason = undefined;
      repo.saveWallet(w);
      a.status = "APPROVED";
      repo.saveApproval(a);
      if (ev) repo.saveRiskEvent({ ...ev, status: "RESOLVED", resolvedAt: nowIso() });
      repo.log("TRADING_RESUMED", "Trading resumed after human approval and policy validation", a.id);
      return { result: "applied", detail: "Trading resumed.", approval: a };
    }

    if (a.kind === "PRICE_ALERT") {
      a.status = "ACKNOWLEDGED";
      if (d === "ACT" && a.symbol && a.tradeType && a.quantity) {
        post.act = { symbol: a.symbol, type: a.tradeType, quantity: a.quantity };
        a.note = `Human chose "${a.tradeType === "SELL" ? "Sell" : "Buy"} ${a.quantity}" from the price alert.`;
      } else a.note = "Dismissed / noted by a human.";
      repo.saveApproval(a);
      repo.log("PRICE_ALERT_RESPONSE", `${a.title}: ${a.note}`, a.id);
      return { result: "applied", detail: a.note, approval: a };
    }

    // PRICE_DROP / MARKET_DATA. Nothing is ever sold automatically; selling only happens if the human picks "Sell position".
    if (d === "SELL" && a.symbol) {
      post.sellSymbol = a.symbol;
      a.note = "Human chose to sell the position (executed through the normal trading engine).";
    }
    a.status = "ACKNOWLEDGED";
    repo.saveApproval(a);
    const ev = a.riskEventId ? repo.riskEvent(a.riskEventId) : undefined;
    if (ev && ev.status === "OPEN") repo.saveRiskEvent({ ...ev, status: "ACKNOWLEDGED" });
    repo.log("RISK_ACKNOWLEDGED", `${a.title} acknowledged`, a.id);
    return { result: "applied", detail: "Acknowledged.", approval: a };
  });

  if (res.result === "applied" || res.result === "reapproval" || res.result === "expired") {
    if (res.approval.status !== "PENDING") await closeAlert(res.approval);
  }
  if (post.act) {
    try {
      const r = await placeOrder({ ...post.act, idempotencyKey: `apr-${approvalId}-act` });
      res.detail = `${post.act.type} ${post.act.quantity} ${post.act.symbol}: ${r.order.status}.`;
    } catch (e) {
      res.detail = `Trade could not run: ${e instanceof Error ? e.message : "error"}`;
      repo.log("ALERT_TRADE_FAILED", res.detail, approvalId);
    }
  }
  if (post.sellSymbol) {
    const h = repo.holding(post.sellSymbol);
    if (h) {
      try {
        const r = await placeOrder({ symbol: post.sellSymbol, type: "SELL", quantity: h.quantity, idempotencyKey: `apr-${approvalId}-sell`, preApproved: ["HIGH_VALUE"] });
        res.detail = `Sold ${h.quantity} ${post.sellSymbol}: ${r.order.status}.`;
      } catch (e) {
        res.detail = `Sell could not run: ${e instanceof Error ? e.message : "error"}`;
        repo.log("SELL_FAILED", res.detail, approvalId);
      }
    }
  }
  if (res.newApproval) {
    const level = (res.newApproval.orderId && repo.order(res.newApproval.orderId)?.riskLevel) || "HIGH";
    res.newApproval = await deliverApproval(res.newApproval.id, level);
  }
  recordSnapshot();
  return res;
}

/** Expire due approvals (server-side, even when no browser is open: runs whenever requests are processed). */
export async function expireDueApprovals(): Promise<number> {
  const store = getStore();
  const expired: ApprovalRequest[] = store.tx(() => {
    const out: ApprovalRequest[] = [];
    for (const a of repo.approvals()) {
      if (a.status === "PENDING" && Date.now() > new Date(a.expiresAt).getTime()) {
        expireApprovalTx(a, "Expired before a human responded. Timeout is never treated as approval.");
        out.push(repo.approval(a.id)!);
      }
    }
    return out;
  });
  for (const a of expired) await closeAlert(a);
  return expired.length;
}

const lastPoll = new Map<string, number>();

/** Read back human decisions from M91 (documented mechanism) for pending requests. Throttled per request. */
export async function syncApprovals(force = false): Promise<number> {
  let applied = 0;
  const provider = getM91();
  for (const a of repo.approvals()) {
    if (a.status !== "PENDING" || (a.deliveryStatus !== "SENT" && a.deliveryStatus !== "MOCK_SENT")) continue;
    if (a.mode !== provider.mode) continue;
    const last = lastPoll.get(a.id) ?? 0;
    if (!force && Date.now() - last < 2500) continue;
    lastPoll.set(a.id, Date.now());
    try {
      const d = await provider.readDecision(a.customId);
      if (d?.label) {
        const r = await applyDecision(a.id, d.label, d.by);
        if (r.result === "applied" || r.result === "reapproval") applied++;
      }
    } catch (e) {
      repo.log("M91_POLL_FAILED", e instanceof Error ? e.message : "Polling failed", a.id);
    }
  }
  return applied;
}

/** Retry delivery of a pending request whose M91 send failed, or re-request attention for an expired risk approval. */
export async function resendApproval(id: string): Promise<ApprovalRequest> {
  const store = getStore();
  const a = repo.approval(id);
  if (!a) throw new AppError("NOT_FOUND", "Approval request not found.", 404);
  if (a.status === "PENDING" && a.deliveryStatus === "FAILED") return deliverApproval(a.id);
  if (a.status === "EXPIRED" && a.kind !== "TRADE" && a.riskEventId) {
    const ev = repo.riskEvent(a.riskEventId);
    if (!ev || ev.status === "RESOLVED") throw new AppError("NOT_ACTIVE", "This risk event is no longer active.", 409);
    const na = store.tx(() => {
      const n = createApprovalRecord({ kind: a.kind, riskEventId: ev.id, title: a.title, riskReason: a.riskReason, symbol: a.symbol });
      repo.saveRiskEvent({ ...ev, approvalId: n.id });
      return n;
    });
    return deliverApproval(na.id, ev.severity);
  }
  throw new AppError("NOT_RESENDABLE", "Only a pending request with failed delivery, or an expired risk request, can be re-sent.", 409);
}
