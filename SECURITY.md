# Security policy

TradeGuard AI is a **paper-trading demo**: no real money, brokerage or payment is involved.

## Reporting a vulnerability

Please open a private security advisory on this repository (Security → Report a vulnerability) rather than a public issue. Include steps to reproduce. Do not include real credentials.

## Handling secrets

- `M91_SEND_LINK` is a credential: anyone holding it can ring every phone in your M91 channel. `GEMINI_API_KEY` and `OWNER_ACCESS_TOKEN` are secrets too.
- Keep them in `.env.local` or your host's secret store. `.env*` files are git-ignored; only `.env.example` (no values) is committed.
- If a secret is ever pasted into a chat, issue, commit or log, treat it as exposed and rotate it.
- Public deployments must set `OWNER_ACCESS_TOKEN` and `DEMO_MODE=false`.
