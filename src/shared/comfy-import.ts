import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

/**
 * A ComfyUI workflow, dropped in as it is (ADR 0045, milestone 2). No `{{slots}}` to write by
 * hand: the places a film's things go are found from the workflow's own nodes, named by the
 * titles its author gave them, and typed by what goes in and out: picture, clip, sound.
 *
 * Works on both of ComfyUI's formats without a server. Running a UI-format file needs it turned
 * into the API format first (`comfy-ui-to-api.ts`), which needs the server's node list.
 */
export type Medium = "picture" | "clip" | "sound";
export interface Slot {
  /** The name a value is given by: the node's title, lower-case, words joined by `_`. */
  readonly name: string;
  readonly label: string;
  readonly type: Medium | "text" | "number" | "boolean";
  readonly node: string;
  readonly key: string;
  readonly default: string | number | boolean;
}
export interface WorkflowSlots { readonly inputs: Slot[]; readonly settings: Slot[]; readonly outputs: Medium[] }
export type ApiGraph = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>;
interface UiNode { id: number | string; type: string; title?: string; mode?: number; widgets_values?: unknown[] | null }

/** Where a film's things go in: the node, the input that names the file, and what it is. */
const LOADS: Record<string, [key: string, type: Medium]> = {
  LoadImage: ["image", "picture"], LoadVideo: ["file", "clip"], VHS_LoadVideo: ["video", "clip"], LoadAudio: ["audio", "sound"],
};
/** A value its author put on the canvas to be changed. */
const VALUES: Record<string, Slot["type"]> = {
  PrimitiveInt: "number", PrimitiveFloat: "number", PrimitiveBoolean: "boolean", PrimitiveString: "text", PrimitiveStringMultiline: "text",
};
const SAVES: Record<string, Medium> = {
  SaveVideo: "clip", VHS_VideoCombine: "clip", SaveWEBM: "clip", SaveImage: "picture", SaveAudio: "sound", SaveAudioMP3: "sound",
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function formatOf(workflow: unknown): "api" | "ui" {
  if (isRecord(workflow) && Array.isArray(workflow["nodes"]) && Array.isArray(workflow["links"])) return "ui";
  const nodes = isRecord(workflow) ? Object.values(workflow) : [];
  if (nodes.length > 0 && nodes.every((n) => isRecord(n) && typeof n["class_type"] === "string" && isRecord(n["inputs"]))) return "api";
  throw new Error("not a ComfyUI workflow: neither its saved format (nodes and links) nor File > Export (API)");
}

/** "REF IMAGE 1" -> ref_image_1; "NAME (output folder)" -> name; "TURBO? (on: 4 steps)" -> turbo. */
const slug = (title: string): string =>
  title.replace(/\(.*$/u, "").toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "");

/** One node as both formats describe it: its type, title, and the value of a named or first widget. */
interface Seen { id: string; type: string; title: string; value: (key: string) => unknown }
function seen(workflow: unknown): Seen[] {
  if (formatOf(workflow) === "api") {
    return Object.entries(workflow as ApiGraph)
      // An id with a colon is a node inside a subgraph: its author's plumbing, not a slot.
      .filter(([id]) => !id.includes(":"))
      .map(([id, n]) => ({ id, type: n.class_type, title: n._meta?.title ?? n.class_type, value: (key) => n.inputs[key] }));
  }
  return ((workflow as { nodes: UiNode[] }).nodes)
    // Muted (2) and bypassed (4) nodes do not run.
    .filter((n) => n.mode !== 2 && n.mode !== 4)
    // The first widget is the file of a loader and the value of a primitive, in every ComfyUI so far.
    .map((n) => ({ id: String(n.id), type: n.type, title: n.title ?? n.type, value: () => n.widgets_values?.[0] }));
}

export function slotsOf(workflow: unknown): WorkflowSlots {
  const inputs: Slot[] = [];
  const settings: Slot[] = [];
  const outputs = new Set<Medium>();
  const taken = new Set<string>();
  const named = (title: string, id: string): string => {
    const base = slug(title) || `node_${id}`;
    const name = taken.has(base) ? `${base}_${id}` : base;
    taken.add(name);
    return name;
  };
  // One written for the studio: what holds a `{{name}}` is the shot's, filled by the provider, and no setting.
  const filled = (v: unknown): boolean => typeof v === "string" && v.includes("{{");
  for (const n of seen(workflow)) {
    const load = LOADS[n.type];
    const kind = VALUES[n.type];
    const made = SAVES[n.type];
    if (made !== undefined) outputs.add(made);
    if (filled(n.value(load?.[0] ?? "value"))) continue;
    if (load !== undefined) {
      inputs.push({ name: named(n.title, n.id), label: n.title, type: load[1], node: n.id, key: load[0], default: String(n.value(load[0]) ?? "") });
    } else if (kind !== undefined) {
      const v = n.value("value");
      const fallback = kind === "number" ? 0 : kind === "boolean" ? false : "";
      settings.push({ name: named(n.title, n.id), label: n.title, type: kind, node: n.id, key: "value", default: typeof v === typeof fallback ? v as typeof fallback : fallback });
    }
  }
  return { inputs, settings, outputs: [...outputs] };
}

/** A dropped-in workflow's settings as a provider keeps them: values by slot name. */
export const SlotValues = z.record(z.string().min(1), z.union([z.string(), z.number(), z.boolean()]));
type Given = Readonly<Record<string, string | number | boolean>>;

/** Why these values do not fit the workflow's slots, or undefined: a name it does not have, or a value of the wrong type. */
function misfit(slots: ReadonlyArray<Slot>, values: Given): string | undefined {
  for (const [name, value] of Object.entries(values)) {
    const slot = slots.find((s) => s.name === name);
    if (slot === undefined) return `this workflow has no slot called ${name}; it has ${slots.map((s) => s.name).join(", ")}`;
    const wants = slot.type === "number" || slot.type === "boolean" ? slot.type : "string";
    if (typeof value !== wants) return `${name} takes a ${slot.type === "text" ? "text" : wants === "string" ? "file" : wants}, not ${JSON.stringify(value)}`;
  }
  return undefined;
}

/** Put values into an API-format workflow by slot name. The workflow given is not changed. */
export function fillSlots(workflow: unknown, values: Given): ApiGraph {
  if (formatOf(workflow) !== "api") throw new Error("a saved (UI-format) workflow is turned into the API format before it is filled");
  const { inputs, settings } = slotsOf(workflow);
  const slots = [...inputs, ...settings];
  const wrong = misfit(slots, values);
  if (wrong !== undefined) throw new Error(wrong);
  const graph = structuredClone(workflow) as ApiGraph;
  for (const [name, value] of Object.entries(values)) {
    const slot = slots.find((s) => s.name === name)!;
    graph[slot.node]!.inputs[slot.key] = value;
  }
  return graph;
}

/**
 * Why a workflow file does not fit a step, or undefined. A step is typed by what it gives and what
 * it needs back (picture, clip, sound), and a wrong workflow is refused when it is set, not when a
 * film is half made. What one with `{{slots}}` takes and makes is its provider's own business; its other settings are checked.
 */
export function workflowProblem(path: string, step: { takes?: Medium; makes: Medium }, settings: Given = {}): string | undefined {
  if (!existsSync(resolve(path))) return `${path} is not there`;
  const text = readFileSync(resolve(path), "utf8");
  try {
    const slots = slotsOf(JSON.parse(text) as unknown);
    if (text.includes("{{")) return misfit(slots.settings, settings);
    const a = (m: Medium | undefined): string => `a ${m ?? "thing"}`;
    if (!slots.outputs.includes(step.makes)) return `this workflow makes ${slots.outputs.map(a).join(" and ") || "nothing it saves"}, and this step needs one that makes ${a(step.makes)}`;
    if (step.takes !== undefined && !slots.inputs.some((s) => s.type === step.takes)) return `this workflow takes ${slots.inputs.map((s) => a(s.type as Medium)).join(" and ") || "nothing"}, and this step gives it ${a(step.takes)}`;
    return misfit(slots.settings, settings);
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/** What a shot brings: files to send up and values to set, by the slot each goes in. */
export interface Shot { readonly clip?: string; readonly pictures?: ReadonlyArray<string>; readonly sound?: string; readonly prompt?: string; readonly seed?: number }

/**
 * A shot's own things, matched to the workflow's slots by type: the clip to its clip slot, the
 * pictures to its picture slots in order, the prompt to the text that is the shot's, the seed.
 * ponytail: the prompt slot is found by name (`prompt`, `this_shot`); a setting on the node
 * names it when a workflow calls it something else.
 */
export function bindShot(slots: WorkflowSlots, shot: Shot): { files: Record<string, string>; values: Record<string, string | number> } {
  const files: Record<string, string> = {};
  const values: Record<string, string | number> = {};
  const of = (type: Slot["type"]): Slot[] => slots.inputs.filter((s) => s.type === type);
  if (shot.clip !== undefined && of("clip")[0] !== undefined) files[of("clip")[0]!.name] = shot.clip;
  if (shot.sound !== undefined && of("sound")[0] !== undefined) files[of("sound")[0]!.name] = shot.sound;
  for (const [i, slot] of of("picture").entries()) if (shot.pictures?.[i] !== undefined) files[slot.name] = shot.pictures[i];
  const prompt = slots.settings.find((s) => s.type === "text" && /^(?:prompt|this_shot|positive)/u.test(s.name));
  if (shot.prompt !== undefined && prompt !== undefined) values[prompt.name] = shot.prompt;
  const seed = slots.settings.find((s) => s.type === "number" && s.name === "seed");
  if (shot.seed !== undefined && seed !== undefined) values[seed.name] = shot.seed;
  return { files, values };
}

/**
 * What to send with a shot. A workflow written for the studio is filled by its `{{names}}`, as it
 * always was. One dropped in gets the shot by its own slots, then the settings set on the node.
 */
export function forShot(
  graph: unknown, shot: Shot,
  named: { files: Record<string, string>; values: Record<string, string | number> }, settings: Given = {},
): { files: Record<string, string>; values: Record<string, string | number | boolean> } {
  if (JSON.stringify(graph).includes("{{")) return named;
  const bound = bindShot(slotsOf(graph), shot);
  return { files: bound.files, values: { ...bound.values, ...settings } };
}

/** A studio workflow without the pictures nobody gave: every node with an `{{image3}}` left over, and every link to it. */
export function withPictures(graph: Record<string, { inputs: Record<string, unknown> }>, pictures: Record<string, string>): typeof graph {
  const left = (v: unknown) => typeof v === "string" && /^\{\{image\d?\}\}$/u.test(v) && !(v.slice(2, -2) in pictures);
  const gone = new Set(Object.entries(graph).filter(([, n]) => Object.values(n.inputs).some(left)).map(([id]) => id));
  return Object.fromEntries(Object.entries(graph).filter(([id]) => !gone.has(id)).map(([id, node]) => [id, {
    ...node, inputs: Object.fromEntries(Object.entries(node.inputs).filter(([, v]) => !(Array.isArray(v) && gone.has(String(v[0]))))),
  }]));
}
