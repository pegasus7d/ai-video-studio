import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { allStages } from "@core/registry.ts";
import { artifactsUsedBy, listRun, latestRun, runById } from "@core/manifest.ts";
import { createDb } from "@core/db/client.ts";
import { topoSort } from "@pipeline/topo.ts";
import * as live from "@api/live.ts";
import { stopRun } from "@api/stop-run.ts";
import { spawnRun } from "@api/spawn-run.ts";
import { editor } from "@api/editor.ts";
import { cast } from "@api/cast.ts";
import { episodes } from "@api/episodes.ts";
import { chat } from "@api/chat.ts";
import { shorts } from "@api/shorts.ts";
import { youtube } from "@api/youtube.ts";
import { uploads } from "@api/uploads.ts";
import { submitEdit } from "@api/submit-edit.ts";
import { tools } from "@api/tools-route.ts";
import { turns } from "@api/turns-route.ts";
import { recipes } from "@api/recipes.ts";
import { workflows } from "@api/workflows.ts";
import { recipePath } from "@core/config/load.ts";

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

  /**
   * The run list, with each run's topic from the manifest.
   *
   * `live` knows what a run is DOING; only the manifest knows what it is ABOUT. A
   * history of `run_mxc57ki5` tells a person nothing; "The Antikythera mechanism"
   * tells them everything.
   */
  app.get("/api/runs", (c) => {
    const db = createDb(join("artifacts", "manifest.db"));
    const runs = live.list().map((run) => {
      const row = runById(db, run.runId);
      return { ...run, ...(row?.topic === undefined ? {} : { topic: row.topic }) };
    });
    return c.json({ runs });
  });

  app.post("/api/runs/:id/stop", (c) => {
    const { status, body } = stopRun(c.req.param("id"));
    return c.json(body, status as 200);
  });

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

  /**
   * The images a run produced, newest last.
   *
   * artifactsUsedBy, not listRun: `artifacts.runId` records only which run first
   * CREATED a row, so a resumed run would report none of the frames it reused. The
   * run_artifacts link is what says "this run used this", which is the question a
   * gallery is asking.
   */
  app.get("/api/runs/:id/frames", (c) => {
    const db = createDb(join("artifacts", "manifest.db"));
    const used = artifactsUsedBy(db, c.req.param("id"))
      .filter((a) => a.stage === "image")
      .flatMap((a) => a.paths.map((path) => ({ path, reused: a.reused })));
    return c.json({ frames: used });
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
    // A typed topic wins over a fixture directory: it is the thing a chat sends.
    const topic = typeof body["topic"] === "string" ? body["topic"].trim() : "";
    const sources = typeof body["sources"] === "string" ? body["sources"] : "";
    const minutes = Number(body["minutes"] ?? 4);

    // A body naming `fromRun` is a re-render of that run with edits. Same endpoint
    // because both are job submission, not a resource create.
    const fromRun = body["fromRun"];
    if (typeof fromRun === "string" && fromRun !== "") {
      const atNode = typeof body["atNode"] === "string" ? body["atNode"] : undefined;
      const { status, body: out } = await submitEdit(fromRun, body["edits"] ?? {}, atNode);
      return c.json(out, status as 200);
    }

    // Checked HERE rather than in the child. A missing profile killed the child
    // instantly, leaving a run directory holding a spawn.err and no log — and the
    // server test that did it on every `bun run check` left fifty-nine of them.
    // Reading a filename is microseconds; there is no reason to learn this from a
    // corpse four seconds later, and a person who typed `hybrid-fastt` deserves to
    // be told now.
    const missing = [
      recipePath(profileId) !== undefined ? "" : `profile "${profileId}"`,
      existsSync(resolve("formats", `${formatId}.yaml`)) ? "" : `format "${formatId}"`,
    ].filter((m) => m !== "");
    if (missing.length > 0) {
      return c.json({ error: `no such ${missing.join(" and no such ")}` }, 400);
    }

    const runId = `run_${Date.now().toString(36)}`;
    // Spawned detached, never run here: a render must outlive a server restart.
    spawnRun({
      runId, profileId, formatId, projectId, fixtureDir, minutes,
      stages: topoSort(allStages()).map((st) => st.kind),
      ...(topic === "" ? {} : { topic }),
      ...(sources === "" ? {} : { sources }),
    });
    return c.json({ runId }, 202);
  });

  app.route("/api", editor());
  app.route("/api", chat());
  app.route("/api", cast());
  app.route("/api", episodes()).route("/api", shorts()).route("/api", youtube());
  app.route("/api", recipes()).route("/api", workflows());
  app.route("/api", uploads());
  app.route("/api/tools", tools());
  app.route("/api/turns", turns());

  return app;
}

export { listRun, latestRun };
