#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { createServer } from "@api/server.ts";
import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import { rehydrate } from "@api/supervise.ts";

/**
 * `bun run ui` — the status server. Static page plus the JSON and SSE routes.
 *
 * Bound to localhost only. The render endpoint starts a 10-30 minute GPU job, and
 * nothing here authenticates: this is a local tool, and binding it wider would make a
 * laptop on a shared network a job queue for anyone on it.
 */
const port = Number(process.env["AVS_PORT"] ?? 4321);
const app = createServer();

/**
 * The built UI from `ui/` (Vite + React + Tailwind + shadcn), which builds into
 * public/. Everything that is not /api falls through to index.html, so the page owns
 * its own routing without the server needing to know any of it.
 */
app.get("/assets/*", (c) => serveStatic(join("public", c.req.path)));
app.get("/favicon.svg", () => serveStatic("public/favicon.svg"));
app.get("*", () => serveStatic("public/index.html"));

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".map": "application/json",
};

function serveStatic(path: string): Response {
  const root = resolve("public");
  const full = resolve(path);
  // The path contains a URL segment, so it is user input however local the server is.
  if (!full.startsWith(root) || !existsSync(full)) {
    return new Response("not built — run `bun run ui:build`", { status: 404 });
  }
  const type = TYPES[extname(full)] ?? "application/octet-stream";
  return new Response(Bun.file(full), { headers: { "content-type": type } });
}

// Rebuild run views from runs/*/run.log before serving, so a restart does not look
// like a machine that has never rendered anything — and resume following whatever is
// still in flight.
await rehydrate(topoSort(allStages()).map((s) => s.kind));

// idleTimeout 0: Bun's default closes a connection idle for 10 s, which cut every SSE
// stream (run events, turn events) between its 15 s heartbeats — the browser saw
// ERR_INCOMPLETE_CHUNKED_ENCODING every ~12 s while an image was generating.
Bun.serve({ port, hostname: "127.0.0.1", fetch: app.fetch, idleTimeout: 0 });
process.stdout.write(`avs ui  http://127.0.0.1:${port}\n`);
