import { z } from "zod";
import type { Profile } from "@core/config/profile.schema.ts";
import { plainSetting, type PlainSetting } from "@core/plain-settings.ts";
import { inputsOfNode, isOn, nodesOf, paramsOf } from "@core/recipe-nodes.ts";
import { NONE, providerById, providersFor } from "@core/registry.ts";

/** A recipe as the page draws it (ADR 0045, 0049): a node a stage kind, a wire an input. Read from the registry, kept nowhere. */
export interface GraphSettings {
  readonly provider: string;
  /** The recipe's values with the provider's defaults filled in. */
  readonly values: Record<string, unknown>;
  /** JSON Schema of the provider's params: what the form is drawn from. */
  readonly schema: unknown;
  /** Each setting in a person's words: what the form says in place of the key. */
  readonly plain: Record<string, PlainSetting>;
}
export interface RecipeNode {
  readonly id: string;
  /** The stage kind it is. For a node the recipe starts with, the same as its id. */
  readonly kind: string;
  /** Added by the recipe (ADR 0049): it can be removed and renamed, and its settings are its own. */
  readonly added: boolean;
  readonly name?: string;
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

function settingsOf(raw: Record<string, unknown>, id: string): GraphSettings | undefined {
  const provider = providerById(id);
  if (provider === undefined) return undefined;
  const parsed = provider.params.safeParse(raw);
  const schema = z.toJSONSchema(provider.params, { unrepresentable: "any", io: "input" });
  return {
    provider: id,
    values: parsed.success && typeof parsed.data === "object" && parsed.data !== null ? parsed.data as Record<string, unknown> : raw,
    schema,
    plain: Object.fromEntries(Object.keys((schema as { properties?: object }).properties ?? {}).map((k) => [k, plainSetting(id, k)])),
  };
}

export function graphOf(recipe: Profile): RecipeGraph {
  const all = nodesOf(recipe);
  return {
    id: recipe.id,
    nodes: all.map((n) => {
      const tools = n.tools.filter((t) => t !== NONE);
      return {
        id: n.id, kind: n.kind, added: n.added, ...(n.name === undefined ? {} : { name: n.name }),
        on: isOn(n), pure: n.stage.pure === true, tools,
        offered: providersFor(n.kind).map((p) => p.meta.id),
        settings: tools.flatMap((t) => settingsOf(paramsOf(recipe, n, t), t) ?? []),
        takes: n.stage.upstream,
      };
    }),
    wires: all.flatMap((n) => inputsOfNode(recipe, n, all).map((i) =>
      ({ from: i.from.id, to: n.id, optional: (n.stage.optional ?? []).includes(i.as) }))),
  };
}
