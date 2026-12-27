import { existsSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import { Format, Profile } from "@core/config/profile.schema.ts";
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

export async function loadProfile(path: string): Promise<Profile> {
  return Profile.parse(parse(await readFile(path, "utf8")));
}

export async function loadFormat(path: string): Promise<Format> {
  return Format.parse(parse(await readFile(path, "utf8")));
}

/** The ordered provider chain for a stage. `none` is a legal terminal (ADR 0014). */
export function chainFor(profile: Profile, stage: string): ReadonlyArray<string> {
  return profile.route[stage] ?? [];
}

/** First entry, for callers that do not care about fallback. */
export function routeFor(profile: Profile, stage: string): string | undefined {
  return chainFor(profile, stage)[0];
}

export function paramsFor(profile: Profile, providerId: string): Record<string, unknown> {
  return profile.providers[providerId] ?? {};
}

/** The inputs a node reads (ADR 0045): its stage's `upstream`, or the recipe's narrower list. */
export function inputsOf(profile: Profile, stage: Stage<StageKind>): ReadonlyArray<StageKind> {
  const wired = profile.wires?.[stage.kind];
  return wired === undefined ? stage.upstream : stage.upstream.filter((k) => wired.includes(k));
}

/** A name the app may read a recipe by: a plain id, or a run's own copy (`.work/<hash>`). Never a path. */
export const RECIPE_ID = /^(?:\.work\/)?[\w-]+$/u;

/** Where a recipe lives (ADR 0045): `recipes/` first, the app's own; then `profiles/`, written by hand. Undefined when neither has it. */
export function recipePath(id: string, recipesDir = "recipes"): string | undefined {
  if (!RECIPE_ID.test(id)) return undefined;
  return [`${recipesDir}/${id}.yaml`, `profiles/${id}.yaml`].find((p) => existsSync(p));
}

export async function loadRecipe(id: string, recipesDir = "recipes"): Promise<Profile> {
  const path = recipePath(id, recipesDir);
  if (path === undefined) throw new Error(`no recipe or profile called "${id}"`);
  return loadProfile(path);
}

/** Every recipe there is by name: the saved ones, then the profiles. */
export function recipeIds(recipesDir = "recipes"): string[] {
  const ids = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".yaml")).map((f) => f.replace(/\.yaml$/u, "")).sort() : []);
  return [...new Set([...ids(recipesDir), ...ids("profiles")])];
}
