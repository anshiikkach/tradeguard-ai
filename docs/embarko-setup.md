# Embarko persistence

**What the docs say** (https://embarko.ai/docs/data.md): Embarko provides each server app a folder at `DATA_DIR` that survives redeploys; use **SQLite** with the file inside it. There is **no managed database**, and data is **not backed up**.

**What TradeGuard does:** `src/services/database.ts` stores JSON documents in one table (`docs(col, id, json)`) in `DATA_DIR/tradeguard.db` using Node's built-in `node:sqlite` (no ORM, no extra dependency). Logical collections: wallet, holdings, orders (also the transaction history), approvals, riskEvents, settings, activity, proposals, meta, snapshots, idem (idempotency keys), priceAlerts, condOrders (open orders), fundTxs.

- Unique constraints: primary key `(col, id)`; `insert()` is `INSERT OR IGNORE`.
- Transactions: `tx()` = `BEGIN IMMEDIATE … COMMIT/ROLLBACK`. Safe for a single process.
- No `DATA_DIR`: an in-memory store is used and Settings shows “temporary, non-persistent demo mode”. It is also used by tests.

**Deploying to Embarko:** do not set `DATA_DIR` yourself (Embarko injects it). Set `OWNER_ACCESS_TOKEN`, `DEMO_MODE=false` (or keep demo on only for a private app), and optionally `M91_*`, `GEMINI_*`. Embarko does not run background workers; to monitor continuously, use its schedules (`embarko.json`) to call a route such as `/api/approvals` with the owner token. Back up the DB file yourself.

**Verified deployment:** the app was deployed to Embarko (Node 22, `npm run build` then `npm start`, which reads `PORT`), and on the live site we checked that `node:sqlite` persistence reports "SQLite file under DATA_DIR", that the owner login works, and that a trade executes. Without `OWNER_ACCESS_TOKEN` a production build refuses to serve wallet endpoints (fail closed).

**Settings that matter (App setup page):** `OWNER_ACCESS_TOKEN` (required, choose a long random value), `APP_URL` (your app's address), `M91_MODE=mock` until you add your own `M91_SEND_LINK`. Add secrets in Embarko's App setup page, never in the repository.

**Caution:** after changing settings, wait until the app is *live* before deploying again. Two overlapping deploys can leave the older one running without the new settings. A temporary (anonymous) deploy is deleted after 24 hours unless you keep it with your Embarko key.
