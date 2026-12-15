# Demo scenarios (Risk & Approvals page)

Require `DEMO_MODE=true` and owner access. Each button runs real service code.

| Scenario | What happens | Expected |
|---|---|---|
| Normal trade | Buys ~INR 10,000 of ITC | `EXECUTED` immediately |
| High-value trade | Buys ~INR 80,000 of TCS | `PENDING_APPROVAL`, M91 request; no money moves. Mock approve → `EXECUTED`; reject → `REJECTED` |
| AI-generated high-risk trade | Validated proposal for INFY submitted | Held for approval (AI rule) |
| Sudden price drop | -8% shock on SBIN (buys a small position first) | Risk event + acknowledge request; no automatic sale |
| Portfolio loss | Builds ~INR 3.3L positions, shocks -20% | Daily loss ≥ 5% → trading paused; approve resume in M91/mock |
| Market data failure | Marks data stale | Trades blocked, system risk event, attention request |
| Approval timeout | Pending approval aged past expiry | `EXPIRED`, order `EXPIRED`, never executes |
| Duplicate human response | Answers an approval twice | Second response ignored; executes once (mock). In real mode answer twice in the M91 app |
| Price target alert | Sets a WIPRO buy target ~3% below, then drops the price 5% | Alert fires once; M91 offers "Buy 10" / "Dismiss" |
| Restore market data | Clears shocks/failure | Data valid again; data-failure event resolves |

Reset everything from Settings → *Reset demo data*.

Note: the high-value, timeout and duplicate-response scenarios force approval even though manual trades normally execute immediately (Settings → manual approval is off by default).
