# 0009 Hono with hc<AppType> for the API, not tRPC
Status: accepted
Decision: The Phase 2 API is Hono with `@hono/zod-validator`; the client gets end-to-end types from `hc<AppType>` with no generated client.
Why: Hono is native on Bun, serves pages, static files and API from one router, and its validators consume the existing Zod schemas directly with no adapter. tRPC is excellent but adds a second routing vocabulary and wants its own input schemas.
Consequence: The CLI and the API both call the same Pipeline and Manifest services; neither owns logic. Deferred to Phase 2 — there is no consumer until a UI exists.
