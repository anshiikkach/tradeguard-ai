import { beforeEach } from "vitest";
import { createStore, setStore } from "@/services/database";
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
    clearShocks();
    setMarketFailure(false);
  });
}
