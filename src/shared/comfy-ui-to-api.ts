import type { ApiGraph } from "@shared/comfy-import.ts";

/**
 * A saved ComfyUI workflow (UI format) as the API graph its server runs (ADR 0045, milestone 2).
 *
 * The UI file keeps widget values as a bare list, so their names come from the server's node
 * list (`GET /object_info`): that is why this needs one. After the method of Mickmumpitz Studio's
 * `agent/h3i_to_api.py` (MIT): notes dropped, reroutes and bypassed nodes followed back to the
 * node that really runs, a linked widget still taking its place in the list.
 *
 * ponytail: flat workflows only. One with subgraphs, or Set/Get nodes, is refused with the way
 * round (export the API format from ComfyUI); flatten them here when a workflow we want has no
 * API export.
 */
type Spec = [type: string | unknown[], opts?: Record<string, unknown>];
export type ObjectInfo = Record<string, { input: { required?: Record<string, Spec>; optional?: Record<string, Spec> } }>;
interface Port { name: string; type: string; link?: number | null }
interface UiNode { id: number; type: string; title?: string; mode?: number; inputs?: Port[]; outputs?: Port[]; widgets_values?: unknown[] | null }
type Link = [id: number, from: number, fromSlot: number, to: number, toSlot: number, type: string];
interface UiWorkflow { nodes: UiNode[]; links: Link[]; definitions?: { subgraphs?: unknown[] } }

const NOTES = new Set(["MarkdownNote", "Note", "Reroute"]);
const WIDGETS = new Set(["INT", "FLOAT", "STRING", "BOOLEAN", "COMBO"]);
const CONTROL = new Set(["fixed", "increment", "decrement", "randomize"]);

export function uiToApi(workflow: unknown, info: ObjectInfo): ApiGraph {
  const wf = workflow as UiWorkflow;
  if ((wf.definitions?.subgraphs?.length ?? 0) > 0 || wf.nodes.some((n) => n.type === "SetNode" || n.type === "GetNode")) {
    throw new Error("this workflow has subgraphs or Set/Get nodes, which are not flattened yet: open it in ComfyUI and use File > Export (API), then drop that file in");
  }
  const links = new Map(wf.links.map((l) => [l[0], l]));
  const nodes = new Map(wf.nodes.map((n) => [n.id, n]));

  /** A link, followed back through reroutes and bypassed nodes to the node that runs; undefined when nothing does. */
  const origin = (start: number | null | undefined): [string, number] | undefined => {
    const seen = new Set<number>();
    for (let id = start; id !== null && id !== undefined && !seen.has(id);) {
      seen.add(id);
      const link = links.get(id);
      const from = link === undefined ? undefined : nodes.get(link[1]);
      if (link === undefined || from === undefined || from.mode === 2) return undefined;
      if (from.type === "Reroute") { id = from.inputs?.[0]?.link; continue; }
      if (from.mode === 4) {
        // A bypassed node passes on its input of the output's type: the same slot when it matches, else the first that does.
        const type = from.outputs?.[link[2]]?.type;
        const ins = from.inputs ?? [];
        id = (ins[link[2]]?.type === type ? ins[link[2]] : ins.find((i) => i.type === type))?.link;
        continue;
      }
      return [String(from.id), link[2]];
    }
    return undefined;
  };

  const runs = wf.nodes.filter((n) => !NOTES.has(n.type) && n.mode !== 2 && n.mode !== 4);
  // All of them at once: a pack is installed for the whole list, not one name a try.
  const missing = [...new Set(runs.filter((n) => info[n.type] === undefined).map((n) => n.type))];
  if (missing.length > 0) throw new Error(`the ComfyUI server does not have ${missing.join(", ")}: install the pack there`);
  const api: ApiGraph = {};
  for (const n of runs) {
    const spec = info[n.type]!.input;
    const linked = new Map((n.inputs ?? []).filter((i) => i.link !== null && i.link !== undefined).map((i) => [i.name, i]));
    const widgets = [...(n.widgets_values ?? [])];
    const inputs: Record<string, unknown> = {};
    let at = 0;
    for (const [name, [type, opts]] of [...Object.entries(spec.required ?? {}), ...Object.entries(spec.optional ?? {})]) {
      const isWidget = Array.isArray(type) || WIDGETS.has(type);
      const from = linked.has(name) ? origin(linked.get(name)!.link) : undefined;
      // A widget holds its place in the list, and the seed's "randomize" after it, linked or not.
      const value = isWidget ? widgets[at++] : undefined;
      if (isWidget && opts?.["control_after_generate"] !== undefined && typeof widgets[at] === "string" && CONTROL.has(widgets[at] as string)) at++;
      if (from !== undefined) inputs[name] = from;
      else if (isWidget && value !== undefined) inputs[name] = value;
      else if (name in (spec.required ?? {})) throw new Error(`${n.type} ("${n.title ?? n.type}") needs ${name}, and nothing that runs is wired to it`);
    }
    api[String(n.id)] = { class_type: n.type, inputs, _meta: { title: n.title ?? n.type } };
  }
  return api;
}
