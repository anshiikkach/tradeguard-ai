/** Simulated Indian delivery-equity charges (educational approximation, not a statement of real rates). */
import type { Paise, TradeType } from "@/types";

export interface ChargeBreakdown {
  brokerage: Paise;
  stt: Paise;
  exchange: Paise;
  gst: Paise;
  sebi: Paise;
  stamp: Paise;
  total: Paise;
}

export function estimateCharges(type: TradeType, value: Paise): ChargeBreakdown {
  const brokerage = Math.min(2000, Math.round(value * 0.0003)); // 0.03% capped at INR 20
  const stt = Math.round(value * 0.001); // 0.1% on delivery buy and sell
  const exchange = Math.round(value * 0.0000297);
  const gst = Math.round((brokerage + exchange) * 0.18);
  const sebi = Math.round(value * 0.000001);
  const stamp = type === "BUY" ? Math.round(value * 0.00015) : 0;
  return { brokerage, stt, exchange, gst, sebi, stamp, total: brokerage + stt + exchange + gst + sebi + stamp };
}
