# TradeGuard AI — Powered by M91

> **AI trades smarter. Humans stay in control.**

TradeGuard AI is an open-source **paper-trading** web app (virtual money, simulated prices) built to show one practical use of [M91](https://m91.msg91.com): when a trade is risky, the software **stops and asks a human**, and only a real human answer lets it continue.

> ⚠️ Paper trading only. No real money, brokerage, or payments. Prices are **simulated**, not live exchange data. AI output is educational, not financial advice.

## Screenshots

Captured in mock mode with simulated prices and virtual money.

| Dashboard | Risk & Approvals |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Risk and Approvals: a high-value trade waiting for a human](docs/screenshots/approvals.png) |

| Markets | Portfolio |
| --- | --- |
| ![Markets with simulated indices](docs/screenshots/markets.png) | ![Portfolio](docs/screenshots/portfolio.png) |

## Live deployment

The author runs a private instance on Embarko: https://tradeguard-ai.embarko.app. It is a **single-user app protected by an owner password** (`OWNER_ACCESS_TOKEN`), so visitors only see a login screen; it is not an open public demo. Run it locally (see Quick start) to try it yourself.

## The problem

Automated and AI-assisted trading is fast, but a risky order (large size, heavy concentration, a sharp loss) should not execute just because software decided so. Notifications by email or chat are quiet and easy to miss. The decision needs an *interruption that a person must answer*, with a record of who decided.

## Why M91

M91 is a Human Attention and Response platform: software or an AI raises an alert that rings every phone in a channel (through silent mode and Do Not Disturb), escalates if nobody answers, and records who responded. TradeGuard uses it as the **approval gate**, not as a notification add-on:

- The risk engine pauses a trade → TradeGuard raises an M91 alert with two answers, **Approve** / **Reject**.
- A human taps one in the M91 app → TradeGuard reads the decision back from M91 and revalidates the trade → executes or rejects.
- Silence is never approval: unanswered requests **expire** and never execute.

So M91 connects **software** (the trading engine), **AI** (the assistant that proposes trades) and **humans** (the people who authorise them).

## Key features

**Human-approval gate (the point of the project)**
- Deterministic risk engine: high-value trade (> INR 50,000), AI trade limit, daily portfolio loss (5%), sudden price drop (5%), concentration (30%), market-data failure.
- Strict order state machine, idempotent submissions, duplicate-response protection, approval expiry (silence is never approval), price-move revalidation.
- Custom M91 answers: **Approve / Approve half / Reject** on trades, **Resume trading / Keep paused**, **Acknowledge / Sell position**, price-target **Buy N / Dismiss**.
- Gemini assistant (or a clearly labelled deterministic assistant) whose structured trade proposals can never execute themselves. Routine questions are answered from app data without using Gemini quota; only open-ended ones go to Gemini, with caching and a quota cool-down.
- Protected demo scenario panel that drives the *real* trading, risk and M91 logic.

**Trading-site features**
- Eight pages: Dashboard, Markets (watchlist, stock detail), Portfolio, AI Assistant, Risk & Approvals, Trade History, Reports, Settings.
- Virtual wallet of INR 10,00,000 (integer paise), weighted-average cost, realised/unrealised P&L, **add/withdraw virtual funds**.
- **Order types:** Market, **Limit**, **Stop-loss**, **Trailing stop**, and **Target + Stop-loss** pair (one fires, the other is cancelled). Resting orders live in *Portfolio → Open orders* and execute at market through the normal engine when triggered; they are checked whenever the app serves requests (no background worker) and reserve nothing while waiting.
- Manual order-panel market trades execute immediately, like a normal trading site; M91 approval for them is an opt-in setting.
- **Price alerts** via M91 (bell on each stock page, plus Portfolio), with a one-tap Buy/Sell response.
- Optional simulated **charges** (brokerage, STT, GST, exchange, SEBI, stamp duty), estimated in the order panel and applied only if enabled in Settings.
- **Reports** (realised P&L by month and stock, win rate, sector allocation), **tradebook and funds CSV export**, **notification centre**.
- Simulated **NIFTY 50, SENSEX, BANK NIFTY, NIFTY IT** (equal-weighted baskets of the simulated stocks, not the real indices), market breadth, top gainers/losers, 6-month high/low.
- Seeded, reproducible simulated prices for 10 Indian stocks and candlestick charts (TradingView Lightweight Charts).

## Tech stack

Next.js (App Router) · TypeScript · Tailwind CSS · Lucide icons · TradingView Lightweight Charts · Zod · Vitest · SQLite via Node's built-in `node:sqlite` (Embarko persistence, see below) · Gemini REST API · M91 send-link API. npm only; one repo; one Next.js app (UI + API routes).

## Architecture

```mermaid
flowchart LR
  U[User] --> N[Next.js app]
  N --> T[Trading engine]
  T --> R[Risk engine]
  R -- low risk --> X[Trade execution]
  R -- needs approval --> M[M91 alert]
  M --> H[Human responds in M91 app]
  H -- decision read back --> T
  T -- revalidate + approved --> X
  X --> D[(Embarko SQLite in DATA_DIR)]
  T --> D
  N --> A[AI assistant / Gemini]
  A -- proposal only --> T
```

```mermaid
sequenceDiagram
  participant U as User
  participant App as TradeGuard
  participant Risk as Risk engine
  participant M91
  participant H as Human (M91 app)
  U->>App: Buy ₹80,000 of TCS
  App->>Risk: evaluate
  Risk-->>App: HIGH_VALUE → approval required
  App->>App: order = PENDING_APPROVAL (no money moves)
  App->>M91: POST alert (Approve / Reject, customId)
  M91->>H: full-volume alert
  H->>M91: taps Approve
  App->>M91: GET /alerts/{customId} → decision.label
  App->>Risk: revalidate (funds, price move, pause, data freshness)
  App->>App: execute paper trade, order = EXECUTED
  App-->>U: approval centre + timeline updated
```

More detail: [docs/architecture.md](docs/architecture.md).

## Quick start (no credentials needed)

Requires **Node.js ≥ 22.13** (uses the built-in `node:sqlite`).

```bash
git clone https://github.com/anshiikkach/tradeguard-ai.git
cd tradeguard-ai
npm install
cp .env.example .env.local
npm run dev
```

Then open http://localhost:3000 in your browser. This address only exists on **your own computer while `npm run dev` is running**; nobody else can open it. To let others use it, deploy your own copy (see *Deploying to Embarko* in [docs/embarko-setup.md](docs/embarko-setup.md)). With the defaults, M91 runs in **mock mode**, the AI uses the **demo assistant**, and data persists to `./data/tradeguard.db`.

| Works with no credentials | Needs configuration |
|---|---|
| All pages, trading, risk engine, demo scenarios, mock approvals, demo AI assistant | Gemini answers (`GEMINI_API_KEY`), real M91 alerts (`M91_MODE=real` + `M91_SEND_LINK`) |

`npm run seed` creates the wallet explicitly (the app also does it on first use); `npm run seed -- --reset` wipes everything.

## Configuration

See [.env.example](.env.example).

| Variable | Purpose |
|---|---|
| `DATA_DIR` | Folder for the SQLite file. Empty → **temporary in-memory demo mode** (labelled in Settings). |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional. Server-side only. |
| `M91_MODE` | `mock` (default) or `real`. A failed real request never falls back to mock. |
| `M91_SEND_LINK` | Your M91 channel "send link" (a credential). |
| `M91_CALLBACK_SECRET` | Optional token appended to the callback URL registered with M91. |
| `M91_AUTHORIZED_RESPONDER_IDS` | Optional allow-list of M91 user ids whose answers count. |
| `OWNER_ACCESS_TOKEN` | Required in production; protects all wallet/state endpoints. |
| `DEMO_MODE` | `true` enables demo scenarios and reset; use `false` for public deployments. |

### Embarko database

Embarko documents **no managed database**; persistence is a SQLite file under the `DATA_DIR` folder it provides. TradeGuard follows that: a small document table in `DATA_DIR/tradeguard.db`. Details, limits (no backups!) and an honest note on atomicity are in [docs/embarko-setup.md](docs/embarko-setup.md).

### Gemini

Set `GEMINI_API_KEY` (default model `gemini-flash-lite-latest`; set `GEMINI_MODEL` if your key supports a different one). The server sends a compact slice of app data as context and requires a JSON answer; proposals are validated with Zod and priced from TradeGuard's own market data. To stay within free-tier quotas, routine questions (stock facts, portfolio, concentration, movers, a sample trade) are answered locally, only open-ended questions call Gemini, answers are cached for 5 minutes, and a 429 pauses Gemini calls for 10 minutes. Every reply says where it came from. Without a key the built-in assistant answers and is labelled as such.

### M91 (real mode)

1. Install the M91 app, create a channel (e.g. “TradeGuard approvals”), add approvers (each must accept the invite).
2. Paper-plane icon → copy the **Send alert link** into `M91_SEND_LINK`; set `M91_MODE=real`.
3. Settings → **Test connection** (a bare GET; raises no alert).
4. Run a scenario on Risk & Approvals and answer in the M91 app.

How it works and what is and isn't verified: [docs/m91-integration.md](docs/m91-integration.md).

## Demo

Open **Risk & Approvals → Demo scenarios**: normal trade, high-value trade, AI high-risk trade, sudden drop, portfolio loss, market data failure, approval timeout, duplicate response, price-target alert, plus *Restore market data*. In mock mode use **Mock approve / Mock reject**; in real mode only the M91 app can answer. See [docs/demo-scenarios.md](docs/demo-scenarios.md).

## Project structure

```
src/app/            pages (dashboard, markets, portfolio, ai-assistant, approvals, history, reports, settings) + api/
src/components/     ui/, layout/, charts/, trading/
src/services/       database, market, indices, risk, trading, conditional, alerts, approvals, monitor,
                    portfolio, reports, funds, charges, ai, m91, scenarios
src/lib, src/config, src/types
scripts/seed.ts     tests/     docs/     .github/workflows/ci.yml
```

## Testing

```bash
npm run lint && npm run typecheck && npm run test && npm run build
```

Tests use the in-memory store and a mocked `fetch`; **no real M91, Gemini or Embarko calls are made**, and CI needs no secrets.

## Security notes

- All secrets stay server-side; nothing sensitive is returned to the browser or logged (the M91 link is never echoed).
- All endpoints except public market data require owner access (`OWNER_ACCESS_TOKEN` cookie login; production refuses to run unprotected). Demo endpoints additionally require `DEMO_MODE=true`.
- Inputs validated with Zod; in-memory rate limiting per client and route.
- M91 callbacks are a *signal only*: the decision is always read back from M91 with the private link, so a forged callback cannot approve anything.
- AI output is untrusted: validated, re-priced from our data, can only create a proposal.

## Known limitations

- Single-user, single-process MVP (matches Embarko's one-process model). Atomicity relies on synchronous SQLite transactions in that one process.
- No backups on Embarko `DATA_DIR`.
- Monitoring and approval expiry run when the server handles requests (the UI polls every few seconds); there is no background worker. For unattended monitoring, call `GET /api/approvals` from a scheduler.
- M91 callback signatures can't be verified yet (secret not exposed by M91), hence read-back verification; local dev has no public callback URL, so polling is used.
- **Verified live** (by the author, once): M91 send-link connection, alert delivery, and the Approve half, Reject and price-alert "Buy 10" answers; Gemini answers through `gemini-flash-lite-latest`. **Not yet exercised live:** plain Approve, Dismiss, Resume trading / Keep paused, Sell position, CI and tests never call the real services. The app has been deployed to Embarko once (SQLite persistence and owner login checked on the live site).
- Limit, stop-loss, trailing and bracket orders are evaluated against simulated prices when the app serves a request, so they will not fire while the app is not running.
- Simulated prices are seeded and static apart from demo shocks.

## License

MIT — see [LICENSE](LICENSE).
