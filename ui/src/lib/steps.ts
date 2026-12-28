import type { RecipeGraph, RecipeNode } from "@/lib/recipe-types";
import type { RunView, StageView } from "@/lib/types";

/**
 * The pipeline as a person sees it (owner, 2026-12-27: "make it simple"): a short line of steps
 * in plain words, only the ones this recipe uses. A helper is not a step: captions are part of
 * Voices, reading footage is part of Edit. The full graph, wires and all, is behind "show all steps".
 */
export type StepStatus = "off" | "waiting" | "running" | "done" | "failed";

export interface Step {
  /** The node the step is, and is opened as. */
  readonly id: string;
  /** The stage kind it is: its icon, and its words while it runs. */
  readonly kind: string;
  readonly name: string;
  readonly status: StepStatus;
  /** One line under the name: "done · 12 s", "painting shot 2 of 4", "waiting". */
  readonly line: string;
  readonly node: RecipeNode;
}

interface Kind { readonly id: string; readonly name: string; readonly doing: string; readonly each?: string; readonly helpers?: ReadonlyArray<string> }
export const STEPS: ReadonlyArray<Kind> = [
  { id: "script", name: "Story", doing: "writing the story" },
  { id: "beats", name: "Shots", doing: "planning the shots" },
  { id: "tts", name: "Voices", doing: "recording the voices", each: "voicing line", helpers: ["stt", "lipsync"] },
  { id: "image", name: "Pictures", doing: "making pictures", each: "making picture" },
  { id: "video", name: "Video", doing: "painting the shots", each: "painting shot", helpers: ["motion", "judge"] },
  { id: "music", name: "Music", doing: "writing the music" },
  { id: "sfx", name: "Sounds", doing: "adding the sounds" },
  { id: "finish", name: "Finish", doing: "finishing the shots", each: "finishing shot", helpers: ["upscale"] },
  { id: "compose", name: "Edit", doing: "editing the film", helpers: ["ingest", "shots", "transcribe", "landmarks", "matte", "camera"] },
  { id: "render", name: "Final film", doing: "making the final film" },
  { id: "check", name: "Check", doing: "checking the film" },
];
/** A dropped-in workflow (ADR 0049): not one of the film's own steps, so it has no place in the line until a wire gives it one. */
const WORKFLOW: Kind = { id: "workflow", name: "Workflow", doing: "running the workflow", each: "working on shot" };

/** A helper has no card, but turning one off is not turning its card off. */
const HELPERS: Record<string, string> = {
  stt: "Captions", lipsync: "Lip sync", motion: "Motion", judge: "Take picker", upscale: "Upscale", ingest: "Reading footage",
  shots: "Finding shots", transcribe: "Transcript", landmarks: "Face tracking", matte: "Cut-out", camera: "Camera tracking",
};
/** A node by the name its card has: "Finish", and "Finish 2" for the second one a recipe adds. */
export function plainNode(id: string, name?: string): string {
  if (name !== undefined) return name;
  const numbered = /^(.+)-(\d+)$/u.exec(id);
  const kind = (k: string): string | undefined => STEPS.find((s) => s.id === k)?.name ?? HELPERS[k] ?? (k === "workflow" ? "Workflow" : undefined);
  return kind(id) ?? (numbered === null ? id : `${kind(numbered[1]!) ?? numbered[1]!} ${numbered[2]!}`);
}

const took = (ms: number): string => {
  const s = Math.round(ms / 1000);
  if (s < 1) return "under 1 s";
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 === 0 ? "" : ` ${s % 60} s`}`;
};

/** One card: a node, and the stages that count as it. */
function stepOf(kind: Kind, node: RecipeNode, own: ReadonlyArray<string>, stages: ReadonlyMap<string, StageView>, reason?: { node: string; says: string }): Step {
  const step = { id: node.id, kind: kind.id, name: plainNode(node.id, node.name), node };
  if (!node.on) return { ...step, status: "off", line: "off" };
  // The step and the helpers that ran with it, as one.
  const mine = own.flatMap((id) => stages.get(id) ?? []).filter((s) => s.status !== "skipped" && (s.stage === node.id || s.status !== "pending"));
  const main = stages.get(node.id);
  if (mine.some((s) => s.status === "failed")) return { ...step, status: "failed", line: reason !== undefined && mine.some((s) => s.stage === reason.node) ? reason.says : "failed" };
  const going = mine.find((s) => s.status === "running");
  if (going !== undefined) {
    const counted = going.stage === node.id && kind.each !== undefined && going.units > 1;
    return { ...step, status: "running", line: counted ? `${kind.each} ${Math.min(going.completed + 1, going.units)} of ${going.units}` : kind.doing };
  }
  if (main?.status === "done" && mine.every((s) => s.status === "done")) {
    const times = mine.flatMap((s: StageView) => (s.startedAt === undefined || s.endedAt === undefined ? [] : [[s.startedAt, s.endedAt] as const]));
    const ms = times.length === 0 ? 0 : Math.max(...times.map((t) => t[1])) - Math.min(...times.map((t) => t[0]));
    return { ...step, status: "done", line: `done · ${took(ms)}` };
  }
  return { ...step, status: "waiting", line: "waiting" };
}

export function stepsOf(
  graph: RecipeGraph, run: RunView | undefined, all = false,
  /** What the chat said about the node a failed film stopped at. */
  reason?: { node: string; says: string },
): Step[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const stages = new Map((run?.stages ?? []).map((s) => [s.stage, s]));
  const line = STEPS.flatMap((kind): Step[] => {
    const node = nodes.get(kind.id);
    const first = node === undefined || (!node.on && !all) ? [] : [stepOf(kind, node, [kind.id, ...(kind.helpers ?? [])], stages, reason)];
    // The nodes a recipe adds (ADR 0049): each its own card, after the step of its kind.
    const added = graph.nodes.filter((n) => n.added === true && (n.kind === kind.id || kind.helpers?.includes(n.kind ?? "") === true) && (n.on || all));
    return [...first, ...added.map((n) => stepOf(kind, n, [n.id], stages, reason))];
  });
  // A workflow goes after the card it works on, and one that reads nothing yet at the end. In the graph's order, so a chain follows itself.
  for (const n of graph.nodes.filter((x) => x.kind === WORKFLOW.id && x.added === true && (x.on || all))) {
    const from = graph.wires.find((w) => w.to === n.id)?.from;
    const at = line.findIndex((c) => c.id === from || (STEPS.find((k) => k.id === c.id)?.helpers?.includes(from ?? "") ?? false));
    line.splice(at === -1 ? line.length : at + 1, 0, stepOf(WORKFLOW, n, [n.id], stages, reason));
  }
  return line;
}

/** The same cards from a run alone: a film in the chat may be older than the recipe beside it. */
const stepsOfRun = (run: RunView): Step[] => stepsOf({
  id: run.runId, wires: [],
  // A stage nobody registered a card for is a node the recipe added: `finish-2` is a Finish.
  nodes: run.stages.map((s) => {
    const kind = /^(.+)-\d+$/u.exec(s.stage)?.[1];
    const added = kind !== undefined && !STEPS.some((k) => k.id === s.stage || k.helpers?.includes(s.stage) === true);
    return { id: s.stage, on: s.status !== "skipped", pure: false, tools: [], offered: [], settings: [], takes: [], ...(added ? { kind, added } : {}) };
  }),
}, run);

/** The card a failed film stopped at. */
export const failedStep = (run: RunView): string | undefined => stepsOfRun(run).find((s) => s.status === "failed")?.id;

/** "about 12 min left" in this step, from the units that have landed. Nothing until one has, or once the guess has run out. */
function timeLeft(s: StageView | undefined, now: number): string[] {
  if (s?.status !== "running" || s.startedAt === undefined || s.lastUnitAt === undefined) return [];
  const left = (s.lastUnitAt - s.startedAt) / s.completed * s.units - (now - s.startedAt);
  if (left <= 0) return [];
  return [left < 60_000 ? "under a minute left" : `about ${Math.round(left / 60_000)} min left`];
}

const spent = (units: number): string => (units === 0 ? "no Colab units" : units < 0.05 ? "under 0.1 units" : `about ${units.toFixed(1)} units`);

/** The film in one line (owner, 2026-12-27): what it is doing and how long is left, or how long it took and what it spent. */
export function statusLine(run: RunView, now = Date.now()): string {
  if (run.status === "failed") return "This film did not finish.";
  if (run.status === "running") {
    const step = stepsOfRun(run).find((s) => s.status === "running");
    const line = step?.line ?? "making the film";
    return [`${line[0]!.toUpperCase()}${line.slice(1)}`, ...timeLeft(run.stages.find((s) => s.stage === step?.id), now)].join(" · ");
  }
  // The steps' own times: after a server restart the run's `startedAt` is when the server first read it.
  const began = Math.min(...run.stages.flatMap((s) => s.startedAt ?? []));
  const { units } = run;
  const faults = run.stages.flatMap((s) => s.notes).filter((n) => n.startsWith("P0 ")).length;
  return [
    run.endedAt === undefined || !Number.isFinite(began) ? "Done" : `Done in ${took(run.endedAt - began)}`,
    ...(units === undefined ? [] : [spent(units)]),
    ...(faults === 0 ? [] : [`${faults} serious problem${faults === 1 ? "" : "s"}: say “check the film”`]),
  ].join(" · ");
}

