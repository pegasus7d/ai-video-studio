import { z } from "zod";
import type { Profile } from "@core/config/profile.schema.ts";
import { inputsOf, paramsFor } from "@core/config/load.ts";
import { allStages, NONE, providerById, providersFor } from "@core/registry.ts";
import { isOn } from "@core/recipe.ts";

/** A recipe as the page draws it (ADR 0045): a node a stage, a wire an input. Read from the registry, kept nowhere. */
export interface GraphSettings {
  readonly provider: string;
  /** The recipe's values with the provider's defaults filled in. */
  readonly values: Record<string, unknown>;
  /** JSON Schema of the provider's params: what the form is drawn from. */
  readonly schema: unknown;
}
export interface RecipeNode {
  readonly id: string;
  readonly on: boolean;
  readonly pure: boolean;
  /** The chain in use, without the `none` that ends it. */
  readonly tools: ReadonlyArray<string>;
  /** Every tool registered for this node. */
  readonly offered: ReadonlyArray<string>;
  readonly settings: ReadonlyArray<GraphSettings>;
  /** Every input this node could take, wired or not. */
  readonly takes: ReadonlyArray<string>;
}
export interface GraphWire { readonly from: string; readonly to: string; readonly optional: boolean }
export interface RecipeGraph {
  readonly id: string;
  readonly nodes: ReadonlyArray<RecipeNode>;
  readonly wires: ReadonlyArray<GraphWire>;
}

function settingsOf(recipe: Profile, id: string): GraphSettings | undefined {
  const provider = providerById(id);
  if (provider === undefined) return undefined;
  const raw = paramsFor(recipe, id);
  const parsed = provider.params.safeParse(raw);
  return {
    provider: id,
    values: parsed.success && typeof parsed.data === "object" && parsed.data !== null ? parsed.data as Record<string, unknown> : raw,
    schema: z.toJSONSchema(provider.params, { unrepresentable: "any", io: "input" }),
  };
}

export function graphOf(recipe: Profile): RecipeGraph {
  const stages = allStages();
  return {
    id: recipe.id,
    nodes: stages.map((s) => {
      const tools = (recipe.route[s.kind] ?? []).filter((t) => t !== NONE);
      return {
        id: s.kind, on: isOn(recipe, s), pure: s.pure === true, tools,
        offered: providersFor(s.kind).map((p) => p.meta.id),
        settings: tools.flatMap((t) => settingsOf(recipe, t) ?? []),
        takes: s.upstream,
      };
    }),
    wires: stages.flatMap((s) => inputsOf(recipe, s).map((from) =>
      ({ from, to: s.kind, optional: (s.optional ?? []).includes(from) }))),
  };
}
