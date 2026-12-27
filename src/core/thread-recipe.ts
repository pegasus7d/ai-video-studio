import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import type { Db } from "@core/db/client.ts";
import { loadRecipe, recipePath } from "@core/config/load.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { hashJson } from "@core/hash.ts";
import { runById } from "@core/manifest.ts";
import { applyOps, RecipeOp } from "@core/recipe.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { appendMessage, messagesFor } from "@core/thread-store.ts";

/**
 * A thread's recipe (ADR 0045): its base, with the ops said in the thread folded in order.
 *
 * The ops ARE messages (`kind: "recipe"`), so a hand edit shows in the chat and a chat edit
 * redraws the graph from one source, and there is no second table to disagree with it.
 * ponytail: a recipe can only be edited inside a thread; give ops a table when that hurts.
 */
export const DEFAULT_RECIPE = "animated-3d";

export interface Working {
  readonly base: string;
  readonly ops: ReadonlyArray<RecipeOp>;
  readonly recipe: Profile;
  /** Somebody chose or changed it here: a run from this thread uses it, not the chat's own pick. */
  readonly edited: boolean;
}

interface Said { kind?: unknown; base?: unknown; ops?: unknown; runId?: unknown }

export async function workingRecipe(db: Db, threadId: string, recipesDir = "recipes"): Promise<Working> {
  let base: string | undefined;
  let ops: RecipeOp[] = [];
  let lastRun: string | undefined;
  for (const m of messagesFor(db, threadId)) {
    const said = JSON.parse(m.payload) as Said;
    if (said.kind === "run" && typeof said.runId === "string") lastRun = said.runId;
    if (said.kind !== "recipe" || typeof said.base !== "string") continue;
    // Another base is another recipe: what was changed on the old one does not follow.
    if (said.base !== base) [base, ops] = [said.base, []];
    ops.push(...RecipeOp.array().parse(said.ops ?? []));
  }
  const edited = base !== undefined;
  // Untouched, the graph is the pipeline of the film the thread last made, else the painted one.
  const ran = lastRun === undefined ? undefined : runById(db, lastRun)?.profileId;
  base ??= ran !== undefined && recipePath(ran, recipesDir) !== undefined ? ran : DEFAULT_RECIPE;
  const folded = applyOps(await loadRecipe(base, recipesDir), ops);
  // Kept ops were checked when they were said; a stage that changed since is the only way here.
  if (!folded.ok) throw new Error(`this thread's recipe no longer folds: ${folded.message}`);
  return { base, ops, recipe: folded.recipe, edited };
}

/** An op in a line a person reads; said the same in the chat and on the command line. */
export const describeOp = (op: RecipeOp): string => {
  switch (op.op) {
    case "set": return `${op.node ?? op.provider}: ${op.key} = ${String(op.value)}`;
    case "add-node": return `a new ${op.kind ?? `copy of ${op.like ?? "a"}`} node${op.after === undefined ? "" : ` after ${op.after}`}`;
    case "remove-node": return `${op.node} is removed`;
    case "rename": return `${op.node} is now called ${op.to}`;
    case "tool": return `${op.node} uses ${op.tools.join(", then ")}`;
    case "off": return `${op.node} is off`;
    case "on": return `${op.node} is on`;
    case "wire": return `${op.from} now feeds ${op.to}`;
    case "unwire": return `${op.from} no longer feeds ${op.to}`;
  }
};

/** What a line about an op needs beside it: the node a setting's tool works for, and what the setting was. */
export interface OpAbout { readonly node?: string; readonly was?: unknown }
function aboutOp(op: RecipeOp, before: Profile): OpAbout {
  if (op.op !== "set") return {};
  const node = graphOf(before).nodes.find((n) => (op.node === undefined || n.id === op.node) && n.settings.some((s) => s.provider === op.provider));
  const [head, sub] = op.key.split(".") as [string, string | undefined];
  const now = node?.settings.find((s) => s.provider === op.provider)?.values[head];
  const was = sub === undefined ? now : (now as Record<string, unknown> | undefined)?.[sub];
  return { ...(node === undefined ? {} : { node: node.id }), ...(was === undefined ? {} : { was }) };
}

export type Recorded =
  | { readonly ok: true; readonly described: string[]; readonly about: OpAbout[]; readonly units?: number; readonly working: Working }
  | { readonly ok: false; readonly message: string };

/** Check ops against the thread's recipe and keep them as one message, or keep nothing. */
export async function recordOps(
  db: Db, threadId: string, raw: unknown, by: string, recipesDir = "recipes",
  /** Units a minute of film costs on a recipe, kept with the change so the line about it stays true. */
  cost?: (recipe: Profile) => number,
): Promise<Recorded> {
  const parsed = RecipeOp.array().min(1).max(3).safeParse(raw);
  if (!parsed.success) return { ok: false, message: `not recipe ops: ${parsed.error.issues[0]?.message ?? "bad input"}` };
  const now = await workingRecipe(db, threadId, recipesDir);
  const folded = applyOps(now.recipe, parsed.data);
  if (!folded.ok) return { ok: false, message: folded.message };
  const described = parsed.data.map(describeOp);
  const about = parsed.data.map((op) => aboutOp(op, now.recipe));
  const units = cost === undefined ? {} : { units: cost(folded.recipe) };
  appendMessage(db, {
    threadId, role: "studio",
    payload: JSON.stringify({ kind: "recipe", base: now.base, ops: parsed.data, described, about, ...units, by }),
  });
  return { ok: true, described, about, ...units, working: await workingRecipe(db, threadId, recipesDir) };
}

/** Stand the thread on a recipe. Its earlier ops belong to the recipe it stood on before. */
function standOn(db: Db, threadId: string, base: string, said: string, by: string): void {
  appendMessage(db, { threadId, role: "studio", payload: JSON.stringify({ kind: "recipe", base, ops: [], described: [said], by }) });
}

export function writeRecipe(path: string, id: string, recipe: Profile): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stringify({ ...recipe, id }));
}

/** A run's own copy of what it ran, named by content, so the film can be redone after the recipe moves on. Returns the id `--profile` takes. */
export function snapshot(recipe: Profile, recipesDir = "recipes"): string {
  const id = `.work/${hashJson(recipe).slice(0, 12)}`;
  writeRecipe(join(recipesDir, `${id}.yaml`), id, recipe);
  return id;
}

const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/u;
export type Done = { readonly ok: true; readonly said: string } | { readonly ok: false; readonly status: 400 | 409; readonly message: string };

/** Write the thread's recipe to `recipes/<id>.yaml` and stand the thread on it. */
export async function saveAs(db: Db, threadId: string, id: string, o: { overwrite: boolean; by: string; recipesDir?: string }): Promise<Done> {
  const dir = o.recipesDir ?? "recipes";
  if (!NAME.test(id)) return { ok: false, status: 400, message: "a recipe's name is lower-case letters, digits and dashes" };
  // `profiles/` is written by hand, and a recipe of the same name would hide it from `--profile`.
  if (existsSync(join("profiles", `${id}.yaml`))) return { ok: false, status: 400, message: `${id} is a profile's name; pick another` };
  const path = join(dir, `${id}.yaml`);
  if (existsSync(path) && !o.overwrite) return { ok: false, status: 409, message: `${id} is already saved; say so to write over it` };
  writeRecipe(path, id, (await workingRecipe(db, threadId, dir)).recipe);
  const said = `saved as the ${id} recipe`;
  standOn(db, threadId, id, said, o.by);
  return { ok: true, said };
}

/** Stand the thread on a saved recipe or a profile. */
export function pick(db: Db, threadId: string, id: string, o: { by: string; recipesDir?: string }): Done {
  if (recipePath(id, o.recipesDir ?? "recipes") === undefined) return { ok: false, status: 400, message: `there is no recipe called "${id}"` };
  const said = `now on the ${id} recipe`;
  standOn(db, threadId, id, said, o.by);
  return { ok: true, said };
}
