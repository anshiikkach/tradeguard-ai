/** Approval requests and their delivery to humans through M91. No trading logic lives here. */
import { appEnv } from "@/config/env";
import { formatInr } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { repo } from "@/services/database";
import { getM91, M91Error } from "@/services/m91";
import type { ApprovalKind, ApprovalRequest, RiskLevel, RuleCode } from "@/types";

export type Decision = "APPROVE" | "APPROVE_HALF" | "REJECT" | "ACK" | "SELL" | "ACT";

/**
 * The response buttons shown in M91 (labels max 24 chars). Keep in sync with classify() below:
 * a label that classify() does not know is ignored and never counts as approval.
 */
const sideWord = (t?: string) => (t === "SELL" ? "Sell" : "Buy");

export function optionsFor(kind: ApprovalKind, quantity?: number, tradeType?: string): string[] {
  switch (kind) {
    case "PRICE_ALERT":
      return quantity ? [`${sideWord(tradeType)} ${quantity}`, "Dismiss"] : ["Got it"];
    case "TRADE":
      return (quantity ?? 0) >= 2 ? ["Approve", "Approve half", "Reject"] : ["Approve", "Reject"];
    case "RESUME_TRADING":
      return ["Resume trading", "Keep paused"];
    case "PRICE_DROP":
      return ["Acknowledge", "Sell position"];
    default:
      return ["Acknowledge"];
  }
}

/** Map an M91 response label to a decision. Unknown labels return null and are never treated as approval. */
export function classify(kind: ApprovalKind, label: string | null | undefined, a?: { quantity?: number; tradeType?: string }): Decision | null {
  const l = (label ?? "").trim().toLowerCase();
  switch (kind) {
    case "PRICE_ALERT":
      if (l === "dismiss" || l === "got it") return "ACK";
      return a?.quantity && l === `${sideWord(a.tradeType)} ${a.quantity}`.toLowerCase() ? "ACT" : null;
    case "TRADE":
      return l === "approve" ? "APPROVE" : l === "approve half" ? "APPROVE_HALF" : l === "reject" ? "REJECT" : null;
    case "RESUME_TRADING":
      return l === "resume trading" || l === "approve" ? "APPROVE" : l === "keep paused" || l === "reject" ? "REJECT" : null;
    case "PRICE_DROP":
      return l === "acknowledge" ? "ACK" : l === "sell position" ? "SELL" : null;
    default:
      return l === "acknowledge" ? "ACK" : null;
  }
}

export interface NewApprovalInput {
  kind: ApprovalKind;
  title: string;
  riskReason: string;
  orderId?: string;
  riskEventId?: string;
  symbol?: string;
  tradeType?: "BUY" | "SELL";
  quantity?: number;
  tradeValue?: number;
  approvedPrice?: number;
  exceptions?: RuleCode[];
  severity?: RiskLevel;
}

/** Persist a PENDING approval (call inside a transaction). Does not contact M91. */
export function createApprovalRecord(i: NewApprovalInput): ApprovalRequest {
  const settings = repo.settings();
  const id = newId("apr");
  const a: ApprovalRequest = {
    id,
    kind: i.kind,
    orderId: i.orderId,
    riskEventId: i.riskEventId,
    title: i.title,
    riskReason: i.riskReason,
    symbol: i.symbol,
    tradeType: i.tradeType,
    quantity: i.quantity,
    tradeValue: i.tradeValue,
    approvedPrice: i.approvedPrice,
    exceptions: i.exceptions ?? [],
    options: optionsFor(i.kind, i.quantity, i.tradeType),
    customId: `tg-${id}`,
    mode: appEnv().m91Mode,
    deliveryStatus: "PENDING",
    status: "PENDING",
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + settings.approvalTimeoutMin * 60_000).toISOString(),
  };
  repo.saveApproval(a);
  repo.log("APPROVAL_CREATED", `${a.kind} approval requested: ${a.title}`, a.id);
  return a;
}

function describe(a: ApprovalRequest, severity: RiskLevel): { title: string; description: string; severity: "MEDIUM" | "HIGH" | "CRITICAL" } {
  const lines = [`Why: ${a.riskReason}`];
  if (a.symbol) lines.push(`Stock: ${a.symbol}`);
  if (a.tradeType && a.quantity) lines.push(`Trade: ${a.tradeType} ${a.quantity} shares @ ~${formatInr(a.approvedPrice ?? 0)} (simulated price)`);
  if (a.tradeValue) lines.push(`Total value: ${formatInr(a.tradeValue)}`);
  lines.push(`Reference: ${a.customId}`);
  const mins = Math.max(1, Math.round((new Date(a.expiresAt).getTime() - new Date(a.createdAt).getTime()) / 60000));
  lines.push(
    a.kind === "TRADE" || a.kind === "RESUME_TRADING"
      ? `If nobody answers within ${mins} min the request expires and nothing executes (paper trading, virtual money).`
      : a.kind === "PRICE_ALERT"
        ? "Your price target was hit. Nothing happens automatically: tap the trade button to execute it, or dismiss."
        : "No automatic action is taken. Acknowledge, or choose a response; nothing is sold unless you pick Sell position.",
  );
  if (a.kind === "PRICE_ALERT") return { title: a.title, description: lines.join("\n"), severity: "MEDIUM" };
  return { title: a.title, description: lines.join("\n"), severity: severity === "CRITICAL" ? "CRITICAL" : "HIGH" };
}

/**
 * Send (or re-send) the attention request. Never throws: failures are recorded on the approval so the
 * request stays PENDING with deliveryStatus FAILED (fails safe, never auto-approves, never falls back to mock).
 */
export async function deliverApproval(id: string, severity: RiskLevel = "HIGH"): Promise<ApprovalRequest> {
  const a = repo.approval(id);
  if (!a || a.status !== "PENDING") return a!;
  const provider = getM91();
  try {
    const d = describe(a, severity);
    const r = await provider.send({ customId: a.customId, title: d.title, description: d.description, severity: d.severity, options: a.options?.length ? a.options : optionsFor(a.kind, a.quantity, a.tradeType) });
    const cur = repo.approval(id)!;
    const updated: ApprovalRequest = { ...cur, m91Ref: r.ref, mode: provider.mode, deliveryStatus: provider.mode === "mock" ? "MOCK_SENT" : "SENT", deliveryError: undefined };
    repo.saveApproval(updated);
    repo.log("M91_SENT", `Attention request ${provider.mode === "mock" ? "(mock) " : ""}sent for ${a.title}`, a.id);
    return updated;
  } catch (e) {
    const msg = e instanceof M91Error ? e.message : "Unexpected error while contacting M91.";
    const cur = repo.approval(id)!;
    const updated: ApprovalRequest = { ...cur, deliveryStatus: "FAILED", deliveryError: msg };
    repo.saveApproval(updated);
    repo.log("M91_FAILED", `Attention request failed: ${msg}`, a.id);
    return updated;
  }
}

/** Best-effort: close the M91 alert once a request is settled. Errors are logged, never thrown. */
export async function closeAlert(a: ApprovalRequest) {
  if (a.deliveryStatus !== "SENT" && a.deliveryStatus !== "MOCK_SENT") return;
  try {
    await getM91().close(a.customId);
  } catch (e) {
    repo.log("M91_CLOSE_FAILED", e instanceof M91Error ? e.message : "Could not close M91 alert", a.id);
  }
}
