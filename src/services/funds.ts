/** Add or withdraw virtual funds. Paper money only: there is no payment, bank or UPI integration. */
import { AppError } from "@/lib/errors";
import { formatInr } from "@/lib/money";
import { newId, nowIso } from "@/lib/util";
import { getStore, repo } from "@/services/database";
import type { FundTx } from "@/types";

export const MAX_FUNDS_TX = 1_00_00_000_00; // INR 1 crore per transaction (paise)

export function moveFunds(type: FundTx["type"], amount: number): FundTx {
  if (!Number.isInteger(amount) || amount <= 0) throw new AppError("INVALID_AMOUNT", "Enter an amount above zero.", 422);
  if (amount > MAX_FUNDS_TX) throw new AppError("AMOUNT_TOO_LARGE", `The limit is ${formatInr(MAX_FUNDS_TX)} per transaction.`, 422);
  return getStore().tx(() => {
    const w = repo.wallet();
    if (type === "WITHDRAW" && amount > w.availableBalance) throw new AppError("INSUFFICIENT_FUNDS", `You can withdraw at most ${formatInr(w.availableBalance)}.`, 422);
    const delta = type === "DEPOSIT" ? amount : -amount;
    w.availableBalance += delta;
    w.initialBalance += delta; // keeps overall P&L about trading, not about deposits
    repo.saveWallet(w);
    const f: FundTx = { id: newId("fund"), type, amount, balanceAfter: w.availableBalance, at: nowIso() };
    repo.saveFundTx(f);
    repo.log(type === "DEPOSIT" ? "FUNDS_ADDED" : "FUNDS_WITHDRAWN", `${type === "DEPOSIT" ? "Added" : "Withdrew"} ${formatInr(amount)} virtual funds`, f.id);
    return f;
  });
}
