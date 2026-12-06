import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { allStages } from "@core/registry.ts";
import { listRun, latestRun } from "@core/manifest.ts";
import { runPipeline } from "@pipeline/run.ts";
import { topoSort } from "@pipeline/topo.ts";
import * as live from "@api/live.ts";

/**
 * A read-mostly HTTP view of the pipeline, plus job submission.
 *
 * Deliberately NOT generated CRUD, which `06-build-order.md` pairs with this server.
 * Every table here is append-only and content-addressed: a `PUT /artifacts/:id` would
 * let a manifest row drift away from the bytes it names, and that exact drift already
 * cost a run tonight — `isFresh` trusted a row whose files were gone and reported
 * "14 reused" while producing nothing. Writing to this schema by hand is not a feature.
 *
 * The one write is `POST /runs`, which is job submission rather than a resource create:
 * a render is 10-30 minutes, so it answers with an id and the work is watched over SSE.
 */
export function createServer(): Hono {
  const app = new Hono();

  app.get("/api/runs", (c) => c.json({ runs: live.list() }));

  app.get("/api/runs/:id", (c) => {
    const run = live.get(c.req.param("id"));
    return run === undefined ? c.json({ error: "no such run" }, 404) : c.json(run);
  });

  /**
   * The live feed. A page that joins late gets a snapshot first, so it renders the run
   * as it stands instead of only what happens from now on — reconnecting mid-render is
   * the normal case, not the exception.
   */
  app.get("/api/runs/:id/events", (c) => {
    const runId = c.req.param("id");
    const run = live.get(runId);
    if (run === undefined) return c.json({ error: "no such run" }, 404);

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ data: JSON.stringify({ kind: "snapshot", run }) });
      if (run.status !== "running") return;

      const queue: live.LiveEvent[] = [];
      let wake: (() => void) | undefined;
      const unsubscribe = live.subscribe(runId, (event: live.LiveEvent) => {
        queue.push(event);
        wake?.();
      });

      try {
        for (;;) {
          while (queue.length > 0) {
            const event = queue.shift();
            if (event === undefined) break;
            await stream.writeSSE({ data: JSON.stringify(event) });
            if (event.kind === "end") return;
          }
          await new Promise<void>((done) => {
            wake = done;
            // A heartbeat, so a proxy or a sleeping laptop does not silently drop a
            // connection that is merely waiting on a three-minute FLUX image.
            setTimeout(done, 15_000);
          });
          await stream.writeSSE({ event: "ping", data: "" });
        }
      } finally {
        unsubscribe();
      }
    });
  });

  /** Serve a produced file — the mp4, or any generated image — for preview. */
  app.get("/api/file", (c) => {
    const path = c.req.query("path") ?? "";
    const root = resolve("artifacts");
    const full = resolve(path);
    // Only ever below artifacts/. A query parameter is user input even when the only
    // user is a page we wrote.
    if (!full.startsWith(`${root}/`) || !existsSync(full)) {
      return c.json({ error: "not an artifact path" }, 400);
    }
    return new Response(Bun.file(full));
  });

  app.post("/api/runs", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const profileId = String(body["profile"] ?? "hybrid-fast");
    const formatId = String(body["format"] ?? "long");
    const projectId = String(body["project"] ?? "api");
    // fixtures/demo, not fixtures/spiderman: the `mock` and `fast` profiles route
    // script at `fixture`, which reads script.txt, and spiderman deliberately has none
    // — its script is written by the LLM. Defaulting to spiderman made every mock run
    // from the UI fail with "fixture script unreadable", which is how this was found.
    const fixtureDir = String(body["fixtures"] ?? "fixtures/demo");
    const minutes = Number(body["minutes"] ?? 4);

    const runId = `run_${Date.now().toString(36)}`;
    void start({ runId, profileId, formatId, projectId, fixtureDir, minutes });
    return c.json({ runId }, 202);
  });

  return app;
}

interface StartOptions {
  runId: string; profileId: string; formatId: string;
  projectId: string; fixtureDir: string; minutes: number;
}

/**
 * Kick off a pipeline run and feed its events into the live registry.
 *
 * NOTE, and it is a real limitation: this runs IN the server process. Restarting the
 * server to pick up a UI change therefore kills any render in flight — which is
 * exactly how a fifteen-minute 14b run was lost. The CLI is unaffected because it owns
 * its own process. Making the server survive a restart means running the pipeline as a
 * child process and rebuilding live state from the manifest on boot; that is a real
 * change and belongs in its own commit, so until then: do not restart while rendering.
 */
async function start(opts: StartOptions): Promise<void> {
  const stages = topoSort(allStages()).map((s) => s.kind);
  live.begin(opts.runId, stages);
  try {
    const profile = await loadProfile(`profiles/${opts.profileId}.yaml`);
    const format = await loadFormat(`formats/${opts.formatId}.yaml`);
    const workDir = resolve("runs", opts.runId);
    const artifactsDir = resolve("artifacts", opts.projectId);
    await mkdir(workDir, { recursive: true });
    await mkdir(artifactsDir, { recursive: true });
    profile.providers["fixture"] = { fixtureDir: opts.fixtureDir, ...profile.providers["fixture"] };

    const topic = await Bun.file(join(opts.fixtureDir, "topic.txt")).text().catch(() => opts.projectId);
    const sources = await Bun.file(join(opts.fixtureDir, "sources.md")).text().catch(() => "");

    const db = createDb(join("artifacts", "manifest.db"));
    const result = await runPipeline({
      db, profile, format, projectId: opts.projectId, runId: opts.runId,
      workDir, artifactsDir, seed: 0,
      topic: topic.trim(), sources, targetMinutes: opts.minutes,
      onEvent: (e) => live.apply(opts.runId, e),
    });

    const rendered = result.artifacts.get("render")?.[0];
    const video = (rendered?.out as { videoPath?: string } | null)?.videoPath;
    live.finish(
      opts.runId,
      result.failed.length > 0 ? "failed" : "done",
      video === undefined ? [] : [video],
    );
  } catch (err) {
    live.apply(opts.runId, {
      kind: "unit:error", stage: "render", unitId: "-", error: String(err),
    });
    live.finish(opts.runId, "failed", []);
  }
}

export { listRun, latestRun };
