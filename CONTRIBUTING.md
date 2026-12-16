# Contributing

1. Node.js 22.13 or newer. `npm install`, `cp .env.example .env.local`, `npm run dev`.
2. Before opening a PR run `npm run lint && npm run typecheck && npm run test && npm run build`.
3. Tests must not call real M91, Gemini or Embarko: use the in-memory store and a mocked `fetch`.
4. Never commit secrets (`.env*` is ignored) or real M91 send links.
5. Keep it paper trading: no real-money, brokerage or payment integrations.
6. Money is integer paise. Risk rules stay deterministic; AI output is untrusted and may only create proposals.
7. PRs are reviewed by the code owner (.github/CODEOWNERS), and Dependabot opens weekly dependency PRs; CI must pass before merging.
