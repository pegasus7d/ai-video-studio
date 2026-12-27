import type { Profile } from "@core/config/profile.schema.ts";
import { MAKES } from "@core/medium.ts";
import { realTools, takes, toolsOf } from "@core/recipe-check.ts";
import { fits, inputsOfNode, isOn, nodeOf, nodesOf, paramsOf, passes, WORKFLOW, type RunNode } from "@core/recipe-nodes.ts";
import { allStages, NONE, providerById, stageFor } from "@core/registry.ts";

/** Adding, removing and naming nodes (ADR 0049). Each changes the recipe it is given, or says why not. */
export interface AddNode { readonly kind?: string | undefined; readonly like?: string | undefined; readonly after?: string | undefined; readonly id?: string | undefined; readonly tools?: ReadonlyArray<string> | undefined; readonly settings?: Readonly<Record<string, unknown>> | undefined; readonly name?: string | undefined }

export const NODE_ID = /^[a-z][a-z0-9-]{0,39}$/u;
/** Point every reader of `from` at `to`, where `to` fills the same input; with no `to`, cut the wire. */
function repoint(r: Profile, all: ReadonlyArray<RunNode>, from: RunNode, to: (reader: RunNode, as: string) => RunNode | undefined, skip: string): void {
  for (const reader of all) {
    if (reader.id === skip || reader.id === from.id) continue;
    const inputs = inputsOfNode(r, reader, all);
    if (!inputs.some((i) => i.from.id === from.id)) continue;
    const next = inputs.flatMap((i) => (i.from.id !== from.id ? [i.from.id] : to(reader, i.as)?.id ?? []));
    if (next.join() !== inputs.map((i) => i.from.id).join()) r.wires = { ...r.wires, [reader.id]: next };
  }
}

export function addNode(r: Profile, op: AddNode): string | undefined {
  const all = nodesOf(r);
  const like = op.like === undefined ? undefined : all.find((n) => n.id === op.like);
  if (op.like !== undefined && like === undefined) return `there is no ${op.like} node`;
  const kind = op.kind ?? like?.kind;
  if (kind === undefined) return "which kind of node? Name a kind, or a node to copy";
  const stage = stageFor(kind);
  if (stage === undefined) return `there is no ${kind} kind; the kinds are ${allStages().map((s) => s.kind).join(", ")}`;
  if (stage.pure === true) return `${kind} is the studio's own code: there is one of it`;
  const after = all.find((n) => n.id === (op.after ?? like?.id ?? kind));
  if (after === undefined) return `there is no ${op.after ?? kind} node`;
  // The first workflow is the first: the node named for the kind is only a place for the tools to register.
  const free = Array.from({ length: 99 }, (_, i) => `${kind}-${i + (kind === WORKFLOW ? 1 : 2)}`).find((id) => !all.some((n) => n.id === id)) ?? "";
  const id = op.id ?? free;
  if (all.some((n) => n.id === id)) return `${id} is taken; pick another name`;
  if (!NODE_ID.test(id)) return "a node's name is lower-case letters, digits and dashes";
  const source = like ?? all.find((n) => n.id === kind)!;
  const offered = toolsOf(kind);
  const tools = op.tools ?? (isOn(source) ? source.tools : realTools(kind).length === 1 ? realTools(kind) : undefined);
  if (tools === undefined) return `which tool for the new ${kind} node? It takes ${offered.join(", ")}`;
  const wrong = tools.find((t) => t !== NONE && !offered.includes(t));
  if (wrong !== undefined) return `${wrong} is not a ${kind} tool; ${kind} takes ${offered.join(", ")}`;
  const node: RunNode = { id, kind: stage.kind, stage, tools, settings: { ...structuredClone(like?.settings ?? {}), ...op.settings }, added: true };
  const bad = tools[0] === undefined ? undefined : providerById(tools[0])?.params.safeParse(paramsOf(r, node, tools[0]));
  if (bad !== undefined && !bad.success && (op.settings !== undefined || kind === WORKFLOW)) return `${tools[0]} refuses ${bad.error.issues[0]?.path.join(".") || "its settings"}: ${bad.error.issues[0]?.message ?? "bad settings"}`;
  const as = fits(r, after, node);
  if (as === undefined && kind === WORKFLOW) {
    const [needs, given] = [passes(r, node), passes(r, after) ?? MAKES[after.kind]];
    return needs === undefined ? `${tools[0] ?? "that tool"} does not say what this workflow works on` : `this workflow needs a ${needs}, and ${after.id} gives ${given === undefined ? "no picture, clip or sound" : `a ${given}`}`;
  }
  if (as === undefined && after.kind !== kind) return `${kind} takes ${takes(r, node)}; ${after.id} gives none of those`;
  // After a node it can read, it reads that node where its kind read something else. Beside its own kind, it reads what that one reads.
  const mine = inputsOfNode(r, as === undefined ? after : source, all).map((i) => (i.as === as ? after.id : i.from.id));
  r.nodes = { ...r.nodes, [id]: { kind, tools: [...tools], settings: { ...node.settings }, ...(op.name === undefined ? {} : { name: op.name }) } };
  r.wires = { ...r.wires, [id]: as === undefined || mine.includes(after.id) ? mine : [...mine, after.id] };
  // Whoever read the node before it, and can read this one in the same place, now does.
  if (as !== undefined) repoint(r, nodesOf(r), after, (reader, was) => (fits(r, node, reader) === was ? node : after), id);
  return undefined;
}

export function removeNode(r: Profile, id: string): string | undefined {
  const all = nodesOf(r);
  const node = all.find((n) => n.id === id);
  if (node === undefined) return `there is no ${id} node`;
  if (!node.added) {
    if (node.stage.pure === true) return `${id} has no tool: it is the studio's own code`;
    r.route[id] = [NONE];
    return undefined;
  }
  // Its readers go back to what it repainted, or to the first node of its kind.
  const medium = passes(r, node) ?? MAKES[node.kind];
  const back = [inputsOfNode(r, node, all).find((i) => medium !== undefined && MAKES[i.as] === medium)?.from, all.find((n) => n.id === node.kind)];
  repoint(r, all, node, (reader, was) => back.find((c) => c !== undefined && c.id !== id && fits(r, c, reader) === was), id);
  const without = <T>(o: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => k !== id));
  r.wires = without(r.wires);
  if (Object.keys(r.nodes ?? {}).length === 1) delete r.nodes;
  else r.nodes = without(r.nodes);
  return undefined;
}

/** What a node is called on its card. Its id stays: units and files are named by it, and a new id would paint them again. */
export function renameNode(r: Profile, id: string, to: string): string | undefined {
  const node = nodeOf(r, id);
  if (node === undefined) return `there is no ${id} node`;
  if (!node.added) return `${id} keeps its name: only an added node is renamed`;
  r.nodes = { ...r.nodes, [id]: { ...r.nodes![id]!, name: to.trim() } };
  return undefined;
}
