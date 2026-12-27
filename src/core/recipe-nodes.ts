import type { Profile } from "@core/config/profile.schema.ts";
import { MAKES, PASSES, type Medium } from "@core/medium.ts";
import { allStages, NONE, providersFor, stageFor } from "@core/registry.ts";
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

/**
 * A recipe's nodes (ADR 0049): one for each stage kind, named by its kind and routed by `route`
 * as always, then the ones the recipe adds under `nodes:`. Read from the file, kept nowhere.
 */
export interface RunNode {
  readonly id: string;
  readonly kind: StageKind;
  readonly stage: Stage<StageKind>;
  /** The chain as the file has it, `none` and all. */
  readonly tools: ReadonlyArray<string>;
  /** An added node's own settings, over its first tool's block in `providers`. */
  readonly settings: Readonly<Record<string, unknown>>;
  readonly added: boolean;
  readonly name?: string;
}
/** One wire, resolved: the node it comes from and the input of the reader it fills. */
export interface NodeInput { readonly from: RunNode; readonly as: StageKind }

export function nodesOf(profile: Profile): RunNode[] {
  const own = allStages().map((stage): RunNode => ({ id: stage.kind, kind: stage.kind, stage, tools: profile.route[stage.kind] ?? [], settings: {}, added: false }));
  const added = Object.entries(profile.nodes ?? {}).flatMap(([id, n]): RunNode[] => {
    const stage = stageFor(n.kind);
    // A node of no kind, or one that hides a kind's own node, is the check's to refuse.
    if (stage === undefined || stageFor(id) !== undefined) return [];
    return [{ id, kind: stage.kind, stage, tools: n.tools, settings: n.settings, added: true, ...(n.name === undefined ? {} : { name: n.name }) }];
  });
  return [...own, ...added];
}

export const nodeOf = (profile: Profile, id: string): RunNode | undefined => nodesOf(profile).find((n) => n.id === id);

/** A node runs when it is pure, or its chain starts with a tool. */
export const isOn = (n: RunNode): boolean => n.stage.pure === true || (n.tools[0] ?? NONE) !== NONE;

/** A tool's settings on a node: the recipe's block for the tool, and over it the node's own when the tool is its first. */
export const paramsOf = (profile: Profile, node: RunNode, tool: string): Record<string, unknown> =>
  ({ ...profile.providers[tool], ...(tool === node.tools[0] ? node.settings : {}) });

/** The kind of a free node: a dropped-in workflow that takes one medium and gives it back, anywhere that medium flows. */
export const WORKFLOW = "workflow";

/** The medium a node takes and gives back, when it is a pass: Finish's is fixed, a workflow's is read from its file by its tool. */
export function passes(profile: Profile, node: RunNode): Medium | undefined {
  if (node.kind !== WORKFLOW) return PASSES[node.kind];
  const tool = providersFor(WORKFLOW).find((p) => p.meta.id === node.tools[0]);
  const parsed = tool?.params.safeParse(paramsOf(profile, node, tool.meta.id));
  return parsed?.success === true ? tool?.passes?.(parsed.data) : undefined;
}

/**
 * The input of `to` that `from` fills, or undefined when the wire is not legal. A kind fills the
 * input named for it; a pass also fills the input named for what it repaints (Finish for Video).
 * A workflow takes whatever makes its medium, and fills the input of whatever it was given.
 */
export function fits(profile: Profile, from: RunNode, to: RunNode, depth = 0): StageKind | undefined {
  // What a workflow hands on is named for what it was handed. ponytail: 20 deep, so a hand-written loop ends; the check names it.
  const gives = from.kind !== WORKFLOW ? from.kind : depth > 20 ? undefined : inputsOfNode(profile, from, undefined, depth + 1)[0]?.as;
  if (gives === undefined) return undefined;
  if (to.kind === WORKFLOW) return MAKES[gives] !== undefined && MAKES[gives] === passes(profile, to) ? gives : undefined;
  if (to.stage.upstream.includes(gives)) return gives;
  const medium = from.kind === WORKFLOW ? undefined : PASSES[from.kind];
  const stands = medium === undefined ? undefined : from.stage.upstream.find((k) => MAKES[k] === medium);
  return stands !== undefined && to.stage.upstream.includes(stands) ? stands : undefined;
}

/** What a node reads: its `wires` entry, or with none the node named for each of its stage's inputs. In the stage's own order. */
export function inputsOfNode(profile: Profile, node: RunNode, all: ReadonlyArray<RunNode> = nodesOf(profile), depth = 0): NodeInput[] {
  const byId = new Map(all.map((n) => [n.id, n]));
  const found = (profile.wires?.[node.id] ?? node.stage.upstream).flatMap((id): NodeInput[] => {
    const from = byId.get(id);
    const as = from === undefined ? undefined : fits(profile, from, node, depth);
    return from === undefined || as === undefined ? [] : [{ from, as }];
  });
  const place = (i: NodeInput): number => node.stage.upstream.indexOf(i.as);
  return found.sort((a, b) => place(a) - place(b));
}

/** Every node after the ones it reads. Throws, by name, on nodes that feed each other. */
export function orderNodes(profile: Profile): RunNode[] {
  const all = nodesOf(profile);
  const ordered: RunNode[] = [];
  const state = new Map<string, "visiting" | "done">();
  const visit = (node: RunNode, trail: ReadonlyArray<string>): void => {
    const seen = state.get(node.id);
    if (seen === "done") return;
    if (seen === "visiting") throw new Error(`these steps feed each other: ${[...trail.slice(trail.indexOf(node.id)), node.id].join(" -> ")}`);
    state.set(node.id, "visiting");
    for (const input of inputsOfNode(profile, node, all)) visit(input.from, [...trail, node.id]);
    state.set(node.id, "done");
    ordered.push(node);
  };
  for (const node of all) visit(node, []);
  return ordered;
}
