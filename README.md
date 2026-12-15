# TradeGuard AI — Powered by M91

> **AI trades smarter. Humans stay in control.**

TradeGuard AI is an open-source **paper-trading** web app (virtual money, simulated prices) built to show one practical use of [M91](https://m91.msg91.com): when a trade is risky, the software **stops and asks a human**, and only a real human answer lets it continue.

> ⚠️ Paper trading only. No real money, brokerage, or payments. Prices are **simulated**, not live exchange data. AI output is educational, not financial advice.

## Trading-site features

- **Order types:** Market, **Limit** (buy lower / sell higher) and **Stop-loss** (sell on a fall). Limit and stop-loss orders rest in *Portfolio → Open orders* and execute at market through the normal engine when the trigger is hit (checked whenever the app serves requests; no background worker). Nothing is reserved while they wait; funds and holdings are checked at trigger time.
- **Price alerts** (M91): bell button on each stock page, plus the Portfolio page.
- **Charges:** brokerage, STT, GST, exchange, SEBI and stamp duty are estimated in the order panel and can be applied to trades (Settings, off by default). Approximate, educational rates.
- **Virtual funds:** add or withdraw paper money (Portfolio). No payments of any kind.
- **Tradebook & funds ledger:** CSV export from Trade History / Portfolio.
- **More order types:** **Trailing stop** (stop ratchets up as the price rises, never down) and **Target + Stop-loss** pair (one fires, the other is cancelled; the pair commits the shares once).
- **Reports:** realized P&L by month and by stock, win rate, charges paid, sector allocation. **Notification centre:** bell in the top bar with recent activity.
- **Market overview:** simulated NIFTY 50, SENSEX, BANK NIFTY and NIFTY IT (equal-weighted baskets of the simulated stocks, not the real indices) in a ticker strip and a chart on Markets, plus market breadth, top gainers/losers, 6-month high/low per stock.

## The problem

Automated and AI-assisted trading is fast, but a risky order (large size, heavy concentration, a sharp loss) should not execute just because software decided so. Notifications by email or chat are quiet and easy to miss. The decision needs an *interruption that a person must answer*, with a record of who decided.

## Why M91

M91 is a Human Attention and Response platform: software or an AI raises an alert that rings every phone in a channel (through silent mode and Do Not Disturb), escalates if nobody answers, and records who responded. TradeGuard uses it as the **approval gate**, not as a notification add-on:

- The risk engine pauses a trade → TradeGuard raises an M91 alert with two answers, **Approve** / **Reject**.
- A human taps one in the M91 app → TradeGuard reads the decision back from M91 and revalidates the trade → executes or rejects.
- Silence is never approval: unanswered requests **expire** and never execute.

So M91 connects **software** (the trading engine), **AI** (the assistant that proposes trades) and **humans** (the people who authorise them).

## Key features

- Seven pages: Dashboard, Markets (+ watchlist and stock detail), Portfolio, AI Assistant, Risk & Approvals, Trade History, Settings.
- Virtual wallet of INR 10,00,000, integer-paise money maths, weighted-average cost, realised/unrealised P&L.
- Seeded, reproducible simulated prices for 10 Indian stocks, candlestick charts (TradingView Lightweight Charts).
- Deterministic risk engine: high-value trade (> INR 50,000), AI trade limits, daily portfolio loss (5%), sudden drop (5%), concentration (30%), market-data failure.
- Strict order state machine, idempotent submissions, duplicate-response protection, approval expiry, price-move revalidation.
- Gemini assistant (or a clearly labelled deterministic demo assistant) with validated, structured trade proposals that can never execute themselves.
- **Price-target alerts** (Portfolio page and order panel): "tell me via M91 when WIPRO falls to ₹450"; optional one-tap Buy/Sell response.
- Manual order-panel trades execute immediately (no approval) unless you turn that on in Settings.
- Protected demo scenario panel that drives the *real* trading/risk/M91 logic.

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
git clone <repository-url>
cd tradeguard-ai
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. With the defaults, M91 runs in **mock mode**, the AI uses the **demo assistant**, and data persists to `./data/tradeguard.db`.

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

Set `GEMINI_API_KEY`. The server sends your app data (prices, holdings) as context and requires a JSON answer; proposals are validated with Zod and priced from TradeGuard's own market data. Without a key the deterministic demo assistant answers and is labelled as such.

### M91 (real mode)

1. Install the M91 app, create a channel (e.g. “TradeGuard approvals”), add approvers (each must accept the invite).
2. Paper-plane icon → copy the **Send alert link** into `M91_SEND_LINK`; set `M91_MODE=real`.
3. Settings → **Test connection** (a bare GET; raises no alert).
4. Run a scenario on Risk & Approvals and answer in the M91 app.

How it works and what is and isn't verified: [docs/m91-integration.md](docs/m91-integration.md).

## Demo

Open **Risk & Approvals → Demo scenarios**: normal trade, high-value trade, AI high-risk trade, sudden drop, portfolio loss, market data failure, approval timeout, duplicate response, plus *Restore market data*. In mock mode use **Mock approve / Mock reject**; in real mode only the M91 app can answer. See [docs/demo-scenarios.md](docs/demo-scenarios.md).

## Project structure

```
src/app/            pages (dashboard, markets, portfolio, ai-assistant, approvals, history, settings) + api/
src/components/     ui/, layout/, charts/, trading/
src/services/       database, market, risk, trading, approvals, monitor, portfolio, ai, m91, scenarios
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
- Real M91 and Gemini paths are implemented from their documentation but **have not been exercised against the live services** in this repository's test runs.
- Simulated prices are seeded and static apart from demo shocks.

## License

MIT — see [LICENSE](LICENSE).
