# Architecture

One Next.js app: React pages in `src/app`, JSON API routes in `src/app/api`, logic in `src/services`.

| Service | Responsibility |
|---|---|
| `database.ts` | Store interface (SQLite in `DATA_DIR`, or labelled in-memory), repositories, transactions, seed. |
| `market.ts` | Seeded OHLC candles, quotes, gainers/losers, demo shocks and failure flag. Single price source for UI, engine and AI. |
| `risk.ts` | Pure, deterministic rules: `evaluateTrade` and `evaluateMonitor`. |
| `trading.ts` | Order state machine, execution, `applyDecision`, expiry, M91 read-back sync. |
| `approvals.ts` | Approval records and delivery to M91 (never throws; failures are recorded). |
| `monitor.ts` | Request-driven risk monitor (daily loss, price drop, data failure) with deduplication. |
| `portfolio.ts` | Valuation, P&L, allocation, performance snapshots. |
| `ai.ts` | Gemini + demo assistant; validates proposals. |
| `m91.ts` | Mock and real providers. |
| `conditional.ts` | Limit, stop-loss, trailing-stop and target+stop-loss (OCO) orders; fires each once, then calls `placeOrder`. |
| `alerts.ts` | Price-target alerts that raise an M91 request (they never trade by themselves). |
| `funds.ts`, `charges.ts` | Virtual deposits/withdrawals; simulated brokerage and tax estimate. |
| `indices.ts`, `reports.ts` | Simulated index baskets; P&L, win-rate and sector reports. |
| `scenarios.ts` | Demo scenarios that call the services above. |

**Money** is integer paise. Cost basis is stored as `totalCost`; average = totalCost / qty; partial sells remove proportional cost.

**Order states:** `CREATED → EXECUTED`; `CREATED → PENDING_APPROVAL → APPROVED → EXECUTED`; `… → REJECTED | EXPIRED | CANCELLED`; `APPROVED → FAILED`. `transition()` rejects anything else, and terminal states never reopen.

**Approval validity:** only a `PENDING`, unexpired request can change. Duplicates, late answers and unknown labels are logged and ignored. An approval grants only the exceptions it was created for (`HIGH_VALUE`, `AI_TRADE`, `CONCENTRATION`); pause, stale data, funds and holdings are always rechecked. If the price moved more than the tolerance (default 2%) the approval is voided and a new one requested.

**Risk events** are deduplicated by key (`MARKET_DATA`, `PORTFOLIO_LOSS:<date>`, `PRICE_DROP:<symbol>:<date>`), so ongoing conditions do not re-alert M91.

**Reference price for the drop rule** is the previous close. Daily loss = Σ holdings × (price − previous close) relative to start-of-day value.

**Concurrency:** all state changes run in one synchronous `BEGIN IMMEDIATE` transaction inside a single process. This is a serialized-execution strategy, not a distributed-lock guarantee.

**Resting orders** are not part of the order state machine until they trigger: a `ConditionalOrder` (`OPEN → TRIGGERED | CANCELLED | FAILED`) is claimed inside a transaction (so it fires once), then a normal `MANUAL` order is placed with idempotency key `cond:<id>`, so funds, holdings, pause and stale-data checks all apply. Trailing stops only ever ratchet up; a target+stop pair cancels its sibling in the same transaction and commits its shares once.

**AI routing:** `askAssistant` answers routine questions from local data, calls Gemini only for open-ended ones, caches answers, and backs off after a 429.
