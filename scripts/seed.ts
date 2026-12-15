/**
 * Initialise (or reset) the TradeGuard database.
 *   npm run seed            -> create wallet + settings if missing (idempotent)
 *   npm run seed -- --reset -> wipe everything and start from INR 1,000,000
 * Persistence: set DATA_DIR (Embarko provides it in production). Without it the store is in-memory and this is a no-op.
 * This script never contacts M91 or Gemini.
 */
import { getStore, repo, resetData } from "../src/services/database";
import { recordSnapshot } from "../src/services/portfolio";

const store = getStore();
if (process.argv.includes("--reset")) resetData();
recordSnapshot();
const w = repo.wallet();
console.log(`Store: ${store.kind} (${store.location})`);
console.log(`Wallet ready. Available virtual balance: INR ${(w.availableBalance / 100).toLocaleString("en-IN")}`);
if (store.kind === "memory") console.log("Note: DATA_DIR is not set, so nothing was persisted. Set DATA_DIR=./data for a persistent SQLite file.");
