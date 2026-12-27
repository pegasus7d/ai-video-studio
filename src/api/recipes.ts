import { isAbsolute, normalize } from "node:path";
import { Hono } from "hono";
import { createDb } from "@core/db/client.ts";
import { recipeIds } from "@core/config/load.ts";
import { nodeTrace } from "@core/node-trace.ts";
import { diagnosisOf } from "@shared/diagnose.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { MANIFEST } from "@core/tool.ts";
import { estimateOf, unitsAMinute } from "@shared/estimate.ts";
import { pick, recordOps, saveAs, workingRecipe, type Working } from "@core/thread-recipe.ts";
import { opForWorkflow } from "@shared/workflow-node.ts";

/**
 * The graph's half of the API (ADR 0045). The hand's edits come here; the chat's go
 * through `/chat`. Both end in `recordOps`, so there is one check and one record.
 */
export interface RecipesOptions { readonly dbPath?: string; readonly recipesDir?: string; readonly runsDir?: string }

export function recipes(opts: RecipesOptions = {}): Hono {
  const app = new Hono();
  const db = () => createDb(opts.dbPath ?? MANIFEST);
  const dir = opts.recipesDir ?? "recipes";
  const runsDir = opts.runsDir ?? "runs";
  // The estimate is for a minute of film: the length is said in the chat, not here.
  const view = (w: Working) => ({ base: w.base, edited: w.edited, graph: graphOf(w.recipe), estimate: estimateOf(w.recipe, 1) });
  const body = async (c: { req: { json: () => Promise<unknown> } }) =>
    await c.req.json().catch(() => ({})) as Record<string, unknown>;

  /** Saved recipes first, then the profiles they started as. */
  app.get("/recipes", (c) => c.json({ recipes: recipeIds(dir) }));

  app.get("/threads/:id/recipe", async (c) => c.json(view(await workingRecipe(db(), c.req.param("id"), dir))));

  app.post("/threads/:id/recipe/ops", async (c) => {
    const done = await recordOps(db(), c.req.param("id"), (await body(c))["ops"], "hand", dir, unitsAMinute);
    return done.ok
      ? c.json({ ...view(done.working), described: done.described })
      : c.json({ error: done.message }, 400);
  });

  /** A workflow file dropped on a + (ADR 0049): what it becomes is read from its slots, and whether it fits there is the recipe's check. */
  app.post("/threads/:id/recipe/workflow", async (c) => {
    const b = await body(c);
    const path = normalize(String(b["path"] ?? ""));
    if (path === "" || isAbsolute(path) || path.startsWith("..") || !path.endsWith(".json")) return c.json({ error: "not a workflow file in this repo" }, 400);
    const op = opForWorkflow(path, String(b["after"] ?? ""));
    const done = typeof op === "string" ? { ok: false as const, message: op } : await recordOps(db(), c.req.param("id"), [op], "hand", dir, unitsAMinute);
    return done.ok ? c.json({ ...view(done.working), described: done.described }) : c.json({ error: done.message }, 400);
  });

  app.post("/threads/:id/recipe/base", async (c) => {
    const done = pick(db(), c.req.param("id"), String((await body(c))["id"] ?? ""), { by: "hand", recipesDir: dir });
    return done.ok ? c.json(view(await workingRecipe(db(), c.req.param("id"), dir))) : c.json({ error: done.message }, done.status);
  });

  app.post("/threads/:id/recipe/save", async (c) => {
    const b = await body(c);
    const id = String(b["id"] ?? "");
    const done = await saveAs(db(), c.req.param("id"), id, { overwrite: b["overwrite"] === true, by: "hand", recipesDir: dir });
    return done.ok ? c.json({ id }, 201) : c.json({ error: done.message }, done.status);
  });

  /**
   * One node of one run, as the page shows it (decision 6, owner 2026-12-27): what it made, its
   * status, time and units. No log: that goes to the chat, through `read_node_log`.
   */
  app.get("/runs/:id/trace", (c) => {
    const t = nodeTrace(db(), c.req.param("id"), c.req.query("stage") ?? "", runsDir);
    return c.json({
      stage: t.stage, summary: t.summary, inputs: t.inputs,
      units: t.units.map((u) => ({ unitId: u.unitId, providerId: u.providerId, durationMs: u.durationMs, reused: u.reused, paths: u.paths, words: u.words })),
    });
  });

  /** A failed run, said plainly: which node, what went wrong in one line, and the recipe change that would fix it. */
  app.get("/runs/:id/diagnosis", async (c) => {
    const d = await diagnosisOf(db(), c.req.param("id"), { runsDir, recipesDir: dir });
    return d === undefined ? c.json({ error: "that run did not fail" }, 404) : c.json(d);
  });

  return app;
}
