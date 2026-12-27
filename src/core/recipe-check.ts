import type { Profile } from "@core/config/profile.schema.ts";
import { fits, inputsOfNode, isOn, nodesOf, orderNodes, paramsOf, passes, WORKFLOW, type RunNode } from "@core/recipe-nodes.ts";
import { allStages, NONE, providerById, providersFor, stageFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/** Whether a recipe can run (ADR 0045, 0049), said by node. Checked before every run and after every op; nothing is repaired during a run. */
export const toolsOf = (kind: string): string[] => providersFor(kind as StageKind).map((p) => p.meta.id);
/** The tools "turn it on" may pick by itself: a mock is never what a person means. */
export const realTools = (kind: string): string[] => toolsOf(kind).filter((t) => !t.startsWith("mock/"));
export const takes = (recipe: Profile, n: RunNode): string =>
  (n.kind === WORKFLOW ? `a ${passes(recipe, n) ?? "picture, a clip or a sound"}` : n.stage.upstream.join(", ") || "nothing");

function wireProblems(recipe: Profile, node: RunNode, all: ReadonlyArray<RunNode>): string[] {
  const filled = new Map<string, string>();
  return (recipe.wires?.[node.id] ?? []).flatMap((id) => {
    const from = all.find((n) => n.id === id);
    if (from === undefined) return [`${node.id} reads ${id}, and there is no ${id} node`];
    const as = fits(recipe, from, node);
    if (as === undefined) return [`${node.id} takes ${takes(recipe, node)}, not ${id}`];
    const first = filled.get(as);
    filled.set(as, id);
    return first === undefined ? [] : [`${node.id} takes one ${as}; it has ${first} and ${id}`];
  });
}

function inputProblems(recipe: Profile, node: RunNode, all: ReadonlyArray<RunNode>): string[] {
  const inputs = inputsOfNode(recipe, node, all);
  // A workflow is a pass: one thing in, the same kind of thing out.
  if (node.kind === WORKFLOW && inputs.length === 1) return isOn(inputs[0]!.from) ? [] : [`${node.id} needs ${inputs[0]!.from.id}, which is off`];
  if (node.kind === WORKFLOW) return [inputs.length === 0 ? `${node.id} has nothing to work on: it takes ${takes(recipe, node)}` : `${node.id} takes one thing; it has ${inputs.map((i) => i.from.id).join(" and ")}`];
  return node.stage.upstream.flatMap((up) => {
    if ((node.stage.optional ?? []).includes(up)) return [];
    const input = inputs.find((i) => i.as === up);
    if (input === undefined) return [`${node.id} needs ${up}: that wire cannot be cut`];
    return isOn(input.from) ? [] : [`${node.id} needs ${input.from.id}, which is off`];
  });
}

/** What is wrong with the file itself, before any node is looked at. */
function fileProblems(recipe: Profile, all: ReadonlyArray<RunNode>): string[] {
  const kinds = allStages().map((s) => s.kind).join(", ");
  const nodes = Object.entries(recipe.nodes ?? {}).flatMap(([id, n]) => (stageFor(n.kind) === undefined ? [`${id} is a ${n.kind}, and there is no ${n.kind} kind; the kinds are ${kinds}`]
    : stageFor(id) !== undefined ? [`${id} is taken: it is the name of a kind's own node`] : []));
  const wires = Object.keys(recipe.wires ?? {}).filter((id) => !all.some((n) => n.id === id)).map((id) => `wires name ${id}, and there is no ${id} node`);
  if (nodes.length + wires.length > 0) return [...nodes, ...wires];
  try { orderNodes(recipe); return []; } catch (e) { return [(e as Error).message]; }
}

/** Why this recipe cannot run, by node; undefined when it can. */
export function checkRecipe(recipe: Profile): string | undefined {
  const all = nodesOf(recipe);
  const on = all.filter(isOn);
  const free = (n: RunNode): boolean => n.kind === WORKFLOW;
  return [
    // A workflow with nothing in it first: everything after it would be refused for reading it, which says less.
    ...on.filter(free).flatMap((n) => inputProblems(recipe, n, all)),
    ...all.flatMap((n) => wireProblems(recipe, n, all)), ...fileProblems(recipe, all),
    ...on.filter((n) => !free(n)).flatMap((n) => inputProblems(recipe, n, all)),
  ][0];
}

/** The before-run check, node by node (`avs recipe check`): inputs, tools and settings of every node that runs. */
export function checkNodes(recipe: Profile): Array<{ node: string; problems: string[] }> {
  const all = nodesOf(recipe);
  const file = fileProblems(recipe, all);
  return [...(file.length === 0 ? [] : [{ node: "recipe", problems: file }]), ...all.filter(isOn).map((n) => {
    const chain = n.stage.pure === true ? [] : n.tools.filter((t) => t !== NONE);
    const tools = chain.filter((t) => !toolsOf(n.kind).includes(t)).map((t) => `${t} is not a ${n.kind} tool; ${n.kind} takes ${toolsOf(n.kind).join(", ")}`);
    const settings = chain.flatMap((t) => {
      const parsed = providerById(t)?.params.safeParse(paramsOf(recipe, n, t));
      return parsed === undefined || parsed.success ? [] : parsed.error.issues.map((i) => `${t} refuses ${i.path.join(".") || "its settings"}: ${i.message}`);
    });
    return { node: n.id, problems: [...wireProblems(recipe, n, all), ...inputProblems(recipe, n, all), ...tools, ...settings] };
  })];
}
