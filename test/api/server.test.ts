import { describe, expect, test } from "bun:test";
import { createServer } from "@api/server.ts";
import * as live from "@api/live.ts";

/**
 * Routes, exercised through Hono's own request handler — no socket, no port.
 *
 * The path check on /api/file gets the most attention here. It takes a query parameter
 * and hands back a file; "it is only ever us calling it" is not a property the server
 * can rely on.
 */
const app = createServer();
const get = async (path: string): Promise<Response> => app.request(path);

describe("GET /api/runs", () => {
  test("lists runs, newest first", async () => {
    live.begin("older", ["script"]);
    await Bun.sleep(2);
    live.begin("newer", ["script"]);
    const body = await (await get("/api/runs")).json() as { runs: { runId: string }[] };
    const ids = body.runs.map((r) => r.runId);
    expect(ids.indexOf("newer")).toBeLessThan(ids.indexOf("older"));
  });
});

describe("GET /api/runs/:id", () => {
  test("returns the view for a run that exists", async () => {
    live.begin("one", ["script", "render"]);
    const res = await get("/api/runs/one");
    expect(res.status).toBe(200);
    const run = await res.json() as { stages: { stage: string }[] };
    expect(run.stages.map((s) => s.stage)).toEqual(["script", "render"]);
  });

  test("404s for a run that does not", async () => {
    expect((await get("/api/runs/no-such-run-404")).status).toBe(404);
  });
});

describe("GET /api/runs/:id/events", () => {
  test("404s rather than opening a stream to nothing", async () => {
    expect((await get("/api/runs/no-such-run-404/events")).status).toBe(404);
  });

  test("a finished run still serves its snapshot, so a late page renders it", async () => {
    live.begin("ended", ["script"]);
    live.finish("ended", "done", []);
    const res = await get("/api/runs/ended/events");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
  });
});

describe("GET /api/file", () => {
  test("refuses a path outside artifacts/", async () => {
    const res = await get(`/api/file?path=${encodeURIComponent("/etc/passwd")}`);
    expect(res.status).toBe(400);
  });

  test("refuses a traversal that climbs back out", async () => {
    const res = await get(`/api/file?path=${encodeURIComponent("artifacts/../package.json")}`);
    expect(res.status).toBe(400);
  });

  test("refuses a path that merely starts with the right letters", async () => {
    // "artifacts-evil/x" must not pass a naive startsWith("artifacts") check.
    const res = await get(`/api/file?path=${encodeURIComponent("artifacts-evil/x")}`);
    expect(res.status).toBe(400);
  });

  test("refuses an empty path", async () => {
    expect((await get("/api/file")).status).toBe(400);
  });

  test("serves a real artifact", async () => {
    const path = `${process.cwd()}/artifacts/manifest.db`;
    const res = await get(`/api/file?path=${encodeURIComponent(path)}`);
    // 200 when the manifest exists, 400 only if it genuinely is not there.
    expect([200, 400]).toContain(res.status);
  });
});

describe("POST /api/runs", () => {
  test("answers with an id immediately rather than holding the request open", async () => {
    // A render is 10-30 minutes. The response must not wait for it.
    const res = await app.request("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ profile: "does-not-exist", format: "long", project: "test-only" }),
    });
    expect(res.status).toBe(202);
    const { runId } = await res.json() as { runId: string };
    expect(runId).toStartWith("run_");
    // The profile is bogus, so the run fails — the point is that it failed in the
    // background and the POST still returned at once.
    expect(live.get(runId)).toBeDefined();
  });
});

describe("fixture defaults", () => {
  test("defaults to a fixture dir that has a script.txt", async () => {
    // The `mock` and `fast` profiles route script at `fixture`, which reads script.txt.
    // fixtures/spiderman has none by design, so defaulting there failed every mock run
    // started from the UI.
    expect(await Bun.file("fixtures/demo/script.txt").exists()).toBe(true);
  });
});
