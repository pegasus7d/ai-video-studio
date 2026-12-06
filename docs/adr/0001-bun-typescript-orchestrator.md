# 0001 TypeScript on Bun as the orchestrator
Status: accepted
Decision: All architecture, contracts and orchestration are TypeScript on Bun. Python appears only as sidecar CLIs.
Why: The renderer and compositions are web tech anyway; Zod gives one source of truth for types and validation; Bun ships SQLite and fast subprocess spawn. Rust was evaluated and rejected: the ceiling is model memory, not language speed, so it would cost weeks and buy nothing.
Consequence: Two languages, but only one owns the architecture. No Python service, no FastAPI, ever.
