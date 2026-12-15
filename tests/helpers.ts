import { beforeEach } from "vitest";
import { createStore, repo, setStore } from "@/services/database";
import { clearShocks, getQuote, setMarketFailure } from "@/services/market";
import { toPaise } from "@/lib/money";

export const qtyFor = (symbol: string, inr: number) => Math.max(1, Math.floor(toPaise(inr) / getQuote(symbol).price));

export function setupFreshStore() {
  beforeEach(() => {
    process.env.M91_MODE = "mock";
    delete process.env.M91_SEND_LINK;
    delete process.env.M91_AUTHORIZED_RESPONDER_IDS;
    delete process.env.GEMINI_API_KEY;
    setStore(createStore("memory"));
    // Most tests exercise the approval workflow, so turn on approval for manual high-value trades.
    repo.saveSettings({ ...repo.settings(), manualHighValueApproval: true });
    clearShocks();
    setMarketFailure(false);
  });
}
