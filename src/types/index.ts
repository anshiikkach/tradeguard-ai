/** All money is stored as integer paise (1 INR = 100 paise). */
export type Paise = number;
export type TradeType = "BUY" | "SELL";
export type OrderSource = "MANUAL" | "AI";
export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type OrderStatus =
  | "CREATED"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "EXECUTED"
  | "CANCELLED"
  | "EXPIRED"
  | "FAILED";
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED" | "CANCELLED" | "ACKNOWLEDGED";
export type ApprovalKind = "TRADE" | "RESUME_TRADING" | "PRICE_DROP" | "MARKET_DATA" | "PRICE_ALERT";
export type DeliveryStatus = "PENDING" | "SENT" | "MOCK_SENT" | "FAILED";
/** Rules whose exception a human approval can grant. */
export type RuleCode = "HIGH_VALUE" | "AI_TRADE" | "CONCENTRATION";

export interface Wallet {
  id: "wallet";
  initialBalance: Paise;
  availableBalance: Paise;
  tradingPaused: boolean;
  pauseReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Holding {
  id: string; // symbol
  symbol: string;
  quantity: number;
  /** Total cost basis in paise; average price = totalCost / quantity. */
  totalCost: Paise;
  updatedAt: string;
}

export interface TimelineEntry {
  at: string;
  status: OrderStatus | "NOTE";
  note: string;
}

export interface TradeOrder {
  id: string;
  symbol: string;
  type: TradeType;
  quantity: number;
  requestedPrice: Paise;
  executionPrice?: Paise;
  totalValue: Paise;
  status: OrderStatus;
  riskLevel: RiskLevel;
  riskReasons: string[];
  source: OrderSource;
  approvalId?: string;
  proposalId?: string;
  realizedPnl?: Paise;
  /** Brokerage + taxes + exchange fees (paise) when charges are enabled in Settings. */
  charges?: Paise;
  failureReason?: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  executedAt?: string;
  timeline: TimelineEntry[];
}

export interface ApprovalRequest {
  id: string;
  kind: ApprovalKind;
  orderId?: string;
  riskEventId?: string;
  title: string;
  riskReason: string;
  symbol?: string;
  tradeType?: TradeType;
  quantity?: number;
  tradeValue?: Paise;
  approvedPrice?: Paise;
  exceptions: RuleCode[];
  /** Response buttons offered to the human in M91. */
  options: string[];
  m91Ref?: string;
  /** Our correlation id, also used as the M91 customId. */
  customId: string;
  mode: "mock" | "real";
  deliveryStatus: DeliveryStatus;
  deliveryError?: string;
  status: ApprovalStatus;
  decision?: string;
  responder?: string;
  supersededBy?: string;
  note?: string;
  createdAt: string;
  expiresAt: string;
  respondedAt?: string;
}

export interface RiskEvent {
  id: string;
  type: "PORTFOLIO_LOSS" | "PRICE_DROP" | "MARKET_DATA";
  severity: RiskLevel;
  symbol?: string;
  description: string;
  status: "OPEN" | "ACKNOWLEDGED" | "RESOLVED";
  dedupKey: string;
  approvalId?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface Settings {
  id: "settings";
  highValueThreshold: Paise;
  aiTradeThreshold: Paise;
  dailyLossPct: number;
  priceDropPct: number;
  concentrationPct: number;
  approvalTimeoutMin: number;
  priceMoveTolerancePct: number;
  monitorEnabled: boolean;
  /** When false (default) manual order-panel trades execute immediately like a normal trading site (no M91 approval for high value or concentration). */
  manualApproval: boolean;
  watchlist: string[];
  /** Simulate brokerage, STT, GST, exchange and stamp charges on executed trades (default off). */
  chargesEnabled: boolean;
}

export interface ActivityLog {
  id: string;
  eventType: string;
  description: string;
  relatedId?: string;
  at: string;
}

export interface Quote {
  symbol: string;
  name: string;
  price: Paise;
  prevClose: Paise;
  open: Paise;
  high: Paise;
  low: Paise;
  change: Paise;
  changePct: number;
  asOf: string;
  stale: boolean;
  simulated: true;
}

export interface Candle {
  time: string; // YYYY-MM-DD
  open: Paise;
  high: Paise;
  low: Paise;
  close: Paise;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  /** BELOW: alert when price falls to or under the target. ABOVE: when it rises to or over it. */
  direction: "BELOW" | "ABOVE";
  targetPrice: Paise;
  /** What you intend to do when it hits (shown in the alert; offered as a one-tap response when quantity is set). */
  side: TradeType;
  quantity?: number;
  status: "ACTIVE" | "TRIGGERED" | "CANCELLED";
  createdAt: string;
  priceAtCreation: Paise;
  triggeredAt?: string;
  triggeredPrice?: Paise;
  approvalId?: string;
}

export interface AiProposal {
  id: string;
  symbol: string;
  action: TradeType;
  quantity: number;
  estimatedValue: Paise;
  price: Paise;
  riskLevel: RiskLevel;
  explanation: string;
  createdAt: string;
}

/** A resting order that executes at market when its trigger price is reached (Limit or Stop-loss). */
export interface ConditionalOrder {
  id: string;
  symbol: string;
  side: TradeType;
  orderType: "LIMIT" | "STOP_LOSS" | "TRAILING_STOP";
  /** Trailing stop: percent below the highest price seen since the order was placed. */
  trailPct?: number;
  highWater?: Paise;
  /** Target + stop-loss pair: when one leg fires, the other is cancelled. */
  ocoGroup?: string;
  ocoLeg?: "TARGET" | "STOP";
  /** BELOW: fires when price falls to or under the trigger. ABOVE: when it rises to or over it. */
  direction: "BELOW" | "ABOVE";
  triggerPrice: Paise;
  quantity: number;
  status: "OPEN" | "TRIGGERED" | "CANCELLED" | "FAILED";
  priceAtCreation: Paise;
  createdAt: string;
  firedAt?: string;
  firedPrice?: Paise;
  resultOrderId?: string;
  resultStatus?: OrderStatus;
  failureReason?: string;
}

export interface FundTx {
  id: string;
  type: "DEPOSIT" | "WITHDRAW";
  amount: Paise;
  balanceAfter: Paise;
  at: string;
}
