import { describe, expect, test } from "bun:test";
import { createServer } from "@api/server.ts";
import { argvForRedo } from "@api/render-command.ts";
import * as live from "@api/live.ts";

/**
 * The editor's HTTP surface. Three things, no CRUD: read a run's timeline, turn an
 * instruction into an edit, and submit a re-render.
 *
 * `argvForRedo` is pure so the argv can be asserted without spawning a render.
 */
const app = createServer();

describe("argvForRedo", () => {
  test("names the run and the edits file, and forces only compose", () => {
    expect(argvForRedo({ fromRun: "run_a", runId: "run_b", editsPath: "/tmp/e.json" })).toEqual([
      "run", "src/cli/index.ts", "redo", "compose",
      "--from-run", "run_a",
      "--run-id", "run_b",
      "--edits", "/tmp/e.json",
    ]);
  });

  test("redo compose, not render: compose is what the edits change", () => {
    // Forcing render alone would reuse the old Timeline and change nothing.
    expect(argvForRedo({ fromRun: "a", runId: "b", editsPath: "/e" })[3]).toBe("compose");
  });
});

describe("GET /api/runs/:id/timeline", () => {
  test("404s for a run nobody has heard of", async () => {
    expect((await app.request("/api/runs/no-such-run-xyz/timeline")).status).toBe(404);
  });
});

describe("POST /api/runs/:id/edits/resolve", () => {
  const resolve = (id: string, body: unknown) =>
    app.request(`/api/runs/${id}/edits/resolve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  test("404s for an unknown run", async () => {
    expect((await resolve("no-such-run-xyz", { instruction: "cut shot 1" })).status).toBe(404);
  });

  test("refuses an empty instruction rather than resolving nothing", async () => {
    live.begin("resolve-empty", ["compose"]);
    expect((await resolve("resolve-empty", { instruction: "   " })).status).toBe(400);
  });
});

describe("POST /api/runs with edits", () => {
  test("an invalid edit document is refused before anything spawns", async () => {
    const res = await app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromRun: "run_x", edits: { shots: { "s": { seconds: -5 } } } }),
    });
    expect(res.status).toBe(400);
  });

  test("an unknown fromRun is a 404, not a spawn that fails later", async () => {
    const res = await app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fromRun: "no-such-run-xyz", edits: { shots: {}, captions: {} } }),
    });
    expect(res.status).toBe(404);
  });
});
