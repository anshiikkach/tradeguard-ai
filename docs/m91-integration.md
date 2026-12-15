# M91 integration

Sources: https://m91.msg91.com/llms.txt and https://m91-api.msg91.com/api/public/api.md.

## Endpoints used (all on your private send link, `M91_SEND_LINK`)

| Action | Call |
|---|---|
| Ask a human | `POST <link>` with `{title, description, severity, customId, responseOptions:[{label, effect:"SHARED"}], isAutoClose:false, callbackUrl?}` |
| Read the answer | `GET <link>/alerts/<customId>` → `data.decision` (`null` until a SHARED response) |
| Close | `POST <link>/close` `{customId}` (404/403 = already closed = success) |
| Check link | `GET <link>` (raises nothing) |

Responses are read from `data` in the `{success, data}` envelope. `delivered: 0` without `deduplicated` is treated as **failure** (nobody reached). `customId` = our approval correlation id (`tg-apr_…`), so repeats collapse.

## Answers

All options are SHARED (one person's answer settles the alert). Defined in `optionsFor()` / `classify()` in `src/services/approvals.ts`:

| Request | Buttons | Effect |
|---|---|---|
| Trade | **Approve**, **Approve half** (only when qty ≥ 2), **Reject** | Execute as asked / execute half the quantity / never execute (all after revalidation) |
| Loss pause | **Resume trading**, **Keep paused** | Unpause after policy check / stay paused |
| Price drop | **Acknowledge**, **Sell position** | Record review / sell the whole position through the normal trading engine (human-chosen, never automatic) |
| Price target hit | **Buy N** / **Sell N** (when a quantity was set) and **Dismiss**, or **Got it** (no quantity) | Buy/Sell executes through the trading engine at the current price; Dismiss does nothing. Severity MEDIUM (rings, no phone-call escalation) |
| Market data | **Acknowledge** | Record review; trading resumes only when data is valid |

We compare `decision.label`. Any label `classify()` does not know is ignored and the request stays pending. A rejection is a decision and never executes.

## Callbacks

M91 can POST to `callbackUrl`, but its HMAC secret is not exposed yet, so TradeGuard cannot verify signatures. `/api/m91/callback` therefore treats the body as a **signal**: it finds the approval by `customId`, **reads the decision back from M91** with the private link, then applies it. Optional `M91_CALLBACK_SECRET` adds a token to the URL. `callbackUrl` is only sent when `APP_URL` is public https. Otherwise (local dev) the server polls on each request (throttled, ~2.5 s).

## Safety

- Mock vs real mode is shown in the top bar, Approvals and Settings. Real failures are recorded as `deliveryStatus: FAILED`; the trade stays `PENDING_APPROVAL`; the UI offers *Retry*. No automatic fallback to mock, no auto-approval.
- Responder authorisation: the M91 channel membership is the boundary; `M91_AUTHORIZED_RESPONDER_IDS` optionally restricts to specific ids (compared with `decision.by`).
- Real mode has no local approve button; mock mode buttons are labelled.
- Retries: send is retried once on network/5xx/429; 4xx is not retried. The link is never logged or returned.
- Escalation: M91 itself escalates HIGH/CRITICAL alerts to a phone call; TradeGuard sets severity from the risk level (CRITICAL → CRITICAL, else HIGH).

## Status

Covered by tests with a mocked `fetch`. **Verified live once** against a real channel: connection test, alert delivery, and the **Approve half**, **Reject** and price-alert **Buy N** answers. **Not yet verified live:** plain Approve, Dismiss, Resume trading / Keep paused, Sell position. Nothing is sent at startup, seeding or in tests.
