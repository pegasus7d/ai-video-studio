import type { Db } from "@core/db/client.ts";
import { loadRecipe } from "@core/config/load.ts";
import { applyOps } from "@core/recipe.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { appendMessage, messagesFor } from "@core/thread-store.ts";
import { diagnosisOf } from "@shared/diagnose.ts";
import { estimateOf, unitsAMinute, type Estimate } from "@shared/estimate.ts";
import { recipeSaid } from "@shared/recipe-intent.ts";
import { pick, recordOps, saveAs, snapshot, workingRecipe } from "@core/thread-recipe.ts";

/**
 * The chat's half of the recipe (ADR 0045): words become the same ops the hand makes.
 *
 * Asked before anything else the chat understands, and only answers when the words name
 * something in this thread's graph, so "make shot 2 seven seconds" never comes here.
 */
export interface RecipeAnswer { readonly status: 200 | 400 | 409; readonly body: Record<string, unknown> }

/** "fix it": make the change offered for the film this thread last made, if it failed and there is one. */
export async function fixReply(db: Db, threadId: string, o: { recipesDir?: string; runsDir?: string } = {}): Promise<RecipeAnswer | undefined> {
  const last = messagesFor(db, threadId).flatMap((m) => {
    const p = JSON.parse(m.payload) as { kind?: string; runId?: string };
    return p.kind === "run" && p.runId !== undefined ? [p.runId] : [];
  }).at(-1);
  const fix = last === undefined ? undefined : (await diagnosisOf(db, last, o))?.fix;
  if (fix === undefined) return undefined;
  const done = await recordOps(db, threadId, fix.ops, "chat", o.recipesDir, unitsAMinute);
  if (!done.ok) return undefined;
  return { status: 200, body: { kind: "recipe", base: done.working.base, ops: fix.ops, described: done.described, about: done.about, units: done.units, by: "chat", next: "Ask for the film again to make it with this." } };
}

export async function recipeReply(db: Db, threadId: string, text: string, recipesDir = "recipes"): Promise<RecipeAnswer | undefined> {
  const now = await workingRecipe(db, threadId, recipesDir);
  if (/^fix (?:it|that)[.!]?$/iu.test(text.trim())) return fixReply(db, threadId, { recipesDir });
  const said = recipeSaid(text, graphOf(now.recipe));
  if (said === undefined) return undefined;
  const refused = (reason: string, status: 400 | 409 = 400): RecipeAnswer => {
    appendMessage(db, { threadId, role: "studio", payload: JSON.stringify({ kind: "refused", reason }) });
    return { status, body: { kind: "refused", reason } };
  };
  if (said.kind === "refused") return refused(said.reason);
  if (said.kind === "ops") {
    const done = await recordOps(db, threadId, said.ops, "chat", recipesDir, unitsAMinute);
    return done.ok
      ? { status: 200, body: { kind: "recipe", base: done.working.base, ops: said.ops, described: done.described, about: done.about, units: done.units, by: "chat" } }
      : refused(done.message);
  }
  const done = said.kind === "save"
    ? await saveAs(db, threadId, said.id, { overwrite: false, by: "chat", recipesDir })
    : pick(db, threadId, said.id, { by: "chat", recipesDir });
  return done.ok
    ? { status: 200, body: { kind: "recipe", base: said.id, ops: [], described: [done.said], by: "chat" } }
    : refused(done.message, done.status);
}

export type ForRun =
  /** More than three Colab units: say what it costs and wait for a yes. */
  | { readonly ask: Estimate }
  /** `profileId`: the copy of the thread's recipe to run. `recipeRules`: its settings win over the words' "full quality". */
  | { readonly profileId?: string; readonly recipeRules?: true };

/** The recipe a film made from this thread runs, and whether to ask before paying for it. */
export async function recipeForRun(
  db: Db, threadId: string | undefined,
  o: { minutes: number; confirmed?: boolean | undefined; painted?: { quality: "preview" | "final"; profileId: string } | undefined }, recipesDir = "recipes",
): Promise<ForRun> {
  const working = threadId === undefined ? undefined : await workingRecipe(db, threadId, recipesDir);
  const edited = working?.edited === true ? working.recipe : undefined;
  // Unedited, only a painted film spends units, at the quality the words asked for.
  const words = edited !== undefined || o.painted === undefined ? undefined
    : applyOps(await loadRecipe(o.painted.profileId, recipesDir), [{ op: "set", provider: "sdcpp/minimax-h3", key: "quality", value: o.painted.quality }]);
  const recipe = edited ?? (words?.ok === true ? words.recipe : undefined);
  if (recipe === undefined) return {};
  const estimate = estimateOf(recipe, o.minutes);
  if (estimate.ask && o.confirmed !== true) return { ask: estimate };
  return edited === undefined ? {} : { profileId: snapshot(edited, recipesDir), recipeRules: true };
}
