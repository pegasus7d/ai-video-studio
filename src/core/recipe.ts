import { z } from "zod";
import { inputsOf } from "@core/config/load.ts";
import { Profile } from "@core/config/profile.schema.ts";
import { allStages, NONE, providerById, providersFor, stageFor } from "@core/registry.ts";
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/**
 * What the chat and the hand can change about a recipe (ADR 0045), as typed values.
 *
 * A recipe is a `Profile`. An op is checked against the registry before it is kept, as an
 * `EditOp` is checked against the film: a wrong one is refused with a reason a model can
 * retry from, and a batch with one wrong op keeps nothing.
 */
const name = z.string().min(1);
export const RecipeOp = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("set"), provider: name, key: name, value: z.union([z.string(), z.number(), z.boolean()]) }),
  z.strictObject({ op: z.literal("tool"), node: name, tools: z.array(name).min(1).max(4) }),
  z.strictObject({ op: z.literal("off"), node: name }),
  z.strictObject({ op: z.literal("on"), node: name }),
  z.strictObject({ op: z.literal("wire"), from: name, to: name }),
  z.strictObject({ op: z.literal("unwire"), from: name, to: name }),
]);
export type RecipeOp = z.infer<typeof RecipeOp>;

export type Folded =
  | { readonly ok: true; readonly recipe: Profile }
  | { readonly ok: false; readonly at: number; readonly message: string };

type AnyStage = Stage<StageKind>;
const optionalOf = (s: AnyStage): ReadonlyArray<string> => s.optional ?? [];
const toolsOf = (kind: string): string[] => providersFor(kind as StageKind).map((p) => p.meta.id);

/** A node runs when it is pure, or its chain starts with a tool. */
export const isOn = (recipe: Profile, s: AnyStage): boolean =>
  s.pure === true || (recipe.route[s.kind]?.[0] ?? NONE) !== NONE;

const inputProblems = (recipe: Profile, s: AnyStage): string[] => s.upstream.flatMap((up) => {
  if (optionalOf(s).includes(up)) return [];
  if (!inputsOf(recipe, s).includes(up)) return [`${s.kind} needs ${up}: that wire cannot be cut`];
  const source = stageFor(up);
  return source !== undefined && !isOn(recipe, source) ? [`${s.kind} needs ${up}, which is off`] : [];
});

/** Why this recipe cannot run, by node; undefined when it can. */
export function checkRecipe(recipe: Profile): string | undefined {
  for (const s of allStages()) {
    const first = isOn(recipe, s) ? inputProblems(recipe, s)[0] : undefined;
    if (first !== undefined) return first;
  }
  return undefined;
}

/** The before-run check, node by node (`avs recipe check`): inputs, tools and settings of every node that runs. */
export function checkNodes(recipe: Profile): Array<{ node: string; problems: string[] }> {
  return allStages().filter((s) => isOn(recipe, s)).map((s) => {
    const chain = s.pure === true ? [] : (recipe.route[s.kind] ?? []).filter((t) => t !== NONE);
    const tools = chain.filter((t) => !toolsOf(s.kind).includes(t)).map((t) => `${t} is not a ${s.kind} tool; ${s.kind} takes ${toolsOf(s.kind).join(", ")}`);
    const settings = chain.flatMap((t) => {
      const parsed = providerById(t)?.params.safeParse(recipe.providers[t] ?? {});
      return parsed === undefined || parsed.success ? [] : parsed.error.issues.map((i) => `${t} refuses ${i.path.join(".") || "its settings"}: ${i.message}`);
    });
    return { node: s.kind, problems: [...inputProblems(recipe, s), ...tools, ...settings] };
  });
}

const routable = (node: string): AnyStage | string => {
  const s = stageFor(node);
  if (s === undefined) return `there is no ${node} node; the nodes are ${allStages().map((x) => x.kind).join(", ")}`;
  return s.pure === true ? `${node} has no tool: it is the studio's own code` : s;
};

function apply(r: Profile, op: RecipeOp, base: Profile): string | undefined {
  switch (op.op) {
    case "set": {
      const provider = providerById(op.provider);
      if (provider === undefined) return `there is no tool called ${op.provider}`;
      // `slots.seed`: one value inside a setting that is itself a list of named values (a workflow's slots).
      const [head, sub] = op.key.split(".") as [string, string | undefined];
      const now = r.providers[op.provider] ?? {};
      const next = { ...now, [head]: sub === undefined ? op.value : { ...(now[head] as Record<string, unknown> | undefined), [sub]: op.value } };
      const parsed = provider.params.safeParse(next);
      // Only what this op touched: `fixture` has no `fixtureDir` until a run gives it one.
      const mine = parsed.success ? undefined : parsed.error.issues.find((i) =>
        i.path[0] === head || (i.code === "unrecognized_keys" && i.keys.includes(head)));
      if (mine !== undefined) return `${op.provider} refuses ${op.key}=${String(op.value)}: ${mine.message}`;
      r.providers[op.provider] = next;
      return undefined;
    }
    case "tool": {
      const s = routable(op.node);
      if (typeof s === "string") return s;
      const wrong = op.tools.find((t) => t !== NONE && !toolsOf(op.node).includes(t));
      if (wrong !== undefined) return `${wrong} is not a ${op.node} tool; ${op.node} takes ${toolsOf(op.node).join(", ")}`;
      r.route[op.node] = [...op.tools];
      return undefined;
    }
    case "off": {
      const s = routable(op.node);
      if (typeof s === "string") return s;
      r.route[op.node] = [NONE];
      return undefined;
    }
    case "on": {
      const s = routable(op.node);
      if (typeof s === "string") return s;
      const had = base.route[op.node];
      const offered = toolsOf(op.node);
      if (had !== undefined && had[0] !== NONE) r.route[op.node] = [...had];
      else if (offered.length === 1) r.route[op.node] = [offered[0]!];
      else if (offered.length === 0) return `${op.node} has no tool yet`;
      else return `which tool for ${op.node}? It takes ${offered.join(", ")}`;
      return undefined;
    }
    case "wire":
    case "unwire": {
      const to = stageFor(op.to);
      if (to === undefined) return `there is no ${op.to} node`;
      if (!to.upstream.includes(op.from as StageKind)) {
        return `${op.to} takes ${to.upstream.join(", ") || "nothing"}, not ${op.from}`;
      }
      const now = inputsOf(r, to).filter((k) => k !== op.from);
      r.wires = { ...r.wires, [op.to]: op.op === "wire" ? [...now, op.from] : now };
      return undefined;
    }
  }
}

/** Fold ops onto a recipe. The base is not changed; one refused op keeps none of them. */
export function applyOps(base: Profile, ops: ReadonlyArray<RecipeOp>): Folded {
  const recipe = structuredClone(base);
  for (const [at, op] of ops.entries()) {
    const message = apply(recipe, op, base) ?? checkRecipe(recipe);
    if (message !== undefined) return { ok: false, at, message };
  }
  return { ok: true, recipe: Profile.parse(recipe) };
}
