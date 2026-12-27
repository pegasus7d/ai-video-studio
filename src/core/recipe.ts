import { z } from "zod";
import { Profile } from "@core/config/profile.schema.ts";
import { checkRecipe, realTools, takes, toolsOf } from "@core/recipe-check.ts";
import { addNode, removeNode, renameNode } from "@core/recipe-node-ops.ts";
import { fits, inputsOfNode, isOn, nodeOf, nodesOf, type RunNode } from "@core/recipe-nodes.ts";
import { NONE, providerById } from "@core/registry.ts";

/**
 * What the chat and the hand can change about a recipe (ADR 0045, 0049), as typed values.
 *
 * A recipe is a `Profile`. An op is checked against the registry before it is kept, as an
 * `EditOp` is checked against the film: a wrong one is refused with a reason a model can
 * retry from, and a batch with one wrong op keeps nothing.
 */
const name = z.string().min(1);
export const RecipeOp = z.discriminatedUnion("op", [
  /** `node`: the added node whose own setting this is. Without it, the tool's setting wherever it is used. */
  z.strictObject({ op: z.literal("set"), provider: name, key: name, value: z.union([z.string(), z.number(), z.boolean()]), node: name.optional() }),
  z.strictObject({ op: z.literal("tool"), node: name, tools: z.array(name).min(1).max(4) }),
  z.strictObject({ op: z.literal("off"), node: name }),
  z.strictObject({ op: z.literal("on"), node: name }),
  z.strictObject({ op: z.literal("wire"), from: name, to: name }),
  z.strictObject({ op: z.literal("unwire"), from: name, to: name }),
  /** A node of `kind`, or a copy of `like`, put after `after`. */
  z.strictObject({
    op: z.literal("add-node"), kind: name.optional(), like: name.optional(), after: name.optional(), id: name.optional(), tools: z.array(name).min(1).max(4).optional(),
    /** Its own settings from the start (a dropped-in workflow's file), and what its card says. */
    settings: z.record(name, z.union([z.string(), z.number(), z.boolean()])).optional(), name: z.string().trim().min(1).max(40).optional(),
  }),
  z.strictObject({ op: z.literal("remove-node"), node: name }),
  z.strictObject({ op: z.literal("rename"), node: name, to: z.string().trim().min(1).max(40) }),
]);
export type RecipeOp = z.infer<typeof RecipeOp>;

export type Folded =
  | { readonly ok: true; readonly recipe: Profile }
  | { readonly ok: false; readonly at: number; readonly message: string };

const routable = (r: Profile, id: string): RunNode | string => {
  const n = nodeOf(r, id);
  if (n === undefined) return `there is no ${id} node; the nodes are ${nodesOf(r).map((x) => x.id).join(", ")}`;
  return n.stage.pure === true ? `${id} has no tool: it is the studio's own code` : n;
};
const setTools = (r: Profile, n: RunNode, tools: ReadonlyArray<string>): void => {
  if (n.added) r.nodes = { ...r.nodes, [n.id]: { ...r.nodes![n.id]!, tools: [...tools] } };
  else r.route[n.id] = [...tools];
};

function set(r: Profile, op: Extract<RecipeOp, { op: "set" }>): string | undefined {
  const provider = providerById(op.provider);
  if (provider === undefined) return `there is no tool called ${op.provider}`;
  const node = op.node === undefined ? undefined : nodeOf(r, op.node);
  if (op.node !== undefined && node === undefined) return `there is no ${op.node} node`;
  const own = node?.added === true ? node : undefined;
  if (own !== undefined && own.tools[0] !== op.provider) return `${op.provider} is not ${own.id}'s tool; it uses ${own.tools[0] ?? "nothing"}`;
  // `slots.seed`: one value inside a setting that is itself a list of named values (a workflow's slots).
  const [head, sub] = op.key.split(".") as [string, string | undefined];
  const block = r.providers[op.provider] ?? {};
  const now = own === undefined ? block : own.settings;
  const next = { ...now, [head]: sub === undefined ? op.value : { ...({ ...block, ...now }[head] as Record<string, unknown> | undefined), [sub]: op.value } };
  const parsed = provider.params.safeParse(own === undefined ? next : { ...block, ...next });
  // Only what this op touched: `fixture` has no `fixtureDir` until a run gives it one.
  const mine = parsed.success ? undefined : parsed.error.issues.find((i) =>
    i.path[0] === head || (i.code === "unrecognized_keys" && i.keys.includes(head)));
  if (mine !== undefined) return `${op.provider} refuses ${op.key}=${String(op.value)}: ${mine.message}`;
  if (own === undefined) r.providers[op.provider] = next;
  else r.nodes = { ...r.nodes, [own.id]: { ...r.nodes![own.id]!, settings: next } };
  return undefined;
}

function apply(r: Profile, op: RecipeOp, base: Profile): string | undefined {
  switch (op.op) {
    case "set": return set(r, op);
    case "add-node": return addNode(r, op);
    case "remove-node": return removeNode(r, op.node);
    case "rename": return renameNode(r, op.node, op.to);
    case "tool": {
      const n = routable(r, op.node);
      if (typeof n === "string") return n;
      const wrong = op.tools.find((t) => t !== NONE && !toolsOf(n.kind).includes(t));
      if (wrong !== undefined) return `${wrong} is not a ${n.kind} tool; ${op.node} takes ${toolsOf(n.kind).join(", ")}`;
      setTools(r, n, op.tools);
      return undefined;
    }
    case "off": {
      const n = routable(r, op.node);
      if (typeof n === "string") return n;
      setTools(r, n, [NONE]);
      return undefined;
    }
    case "on": {
      const n = routable(r, op.node);
      if (typeof n === "string") return n;
      const was = nodeOf(base, op.node);
      const offered = realTools(n.kind);
      if (was !== undefined && isOn(was)) setTools(r, n, was.tools);
      else if (offered.length === 1) setTools(r, n, offered);
      else if (offered.length === 0) return `${op.node} has no tool yet`;
      else return `which tool for ${op.node}? It takes ${offered.join(", ")}`;
      return undefined;
    }
    case "wire":
    case "unwire": {
      const all = nodesOf(r);
      const [from, to] = [all.find((n) => n.id === op.from), all.find((n) => n.id === op.to)];
      if (to === undefined) return `there is no ${op.to} node`;
      const as = from === undefined ? undefined : fits(r, from, to);
      if (as === undefined) return `${op.to} takes ${takes(r, to)}, not ${op.from}`;
      // One wire an input: a new one takes the place of the one that was there.
      const now = inputsOfNode(r, to, all).filter((i) => i.from.id !== op.from && (op.op === "unwire" || i.as !== as)).map((i) => i.from.id);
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
