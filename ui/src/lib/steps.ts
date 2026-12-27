import type { OpAbout, RecipeGraph, RecipeNode, RecipeOp } from "@/lib/recipe-types";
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
  { id: "finish", name: "Finish", doing: "finishing the shots", each: "finishing shot", helpers: ["upscale"] },
  { id: "compose", name: "Edit", doing: "editing the film", helpers: ["ingest", "shots", "transcribe", "landmarks", "matte", "camera"] },
  { id: "render", name: "Final film", doing: "making the final film" },
];

const took = (ms: number): string => {
  const s = Math.round(ms / 1000);
  if (s < 1) return "under 1 s";
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 === 0 ? "" : ` ${s % 60} s`}`;
};

export function stepsOf(
  graph: RecipeGraph, run: RunView | undefined, all = false,
  /** What the chat said about the node a failed film stopped at. */
  reason?: { node: string; says: string },
): Step[] {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const stages = new Map((run?.stages ?? []).map((s) => [s.stage, s]));
  return STEPS.flatMap((kind): Step[] => {
    const node = nodes.get(kind.id);
    if (node === undefined || (!node.on && !all)) return [];
    const step = { id: kind.id, name: kind.name, node };
    if (!node.on) return [{ ...step, status: "off", line: "off" }];
    // The step and the helpers that ran with it, as one.
    const mine = [kind.id, ...(kind.helpers ?? [])].flatMap((id) => stages.get(id) ?? [])
      .filter((s) => s.status !== "skipped" && (s.stage === kind.id || s.status !== "pending"));
    const main = stages.get(kind.id);
    const bad = mine.find((s) => s.status === "failed");
    if (bad !== undefined) return [{ ...step, status: "failed", line: reason !== undefined && mine.some((s) => s.stage === reason.node) ? reason.says : "failed" }];
    const going = mine.find((s) => s.status === "running");
    if (going !== undefined) {
      const counted = going.stage === kind.id && kind.each !== undefined && going.units > 1;
      return [{ ...step, status: "running", line: counted ? `${kind.each} ${Math.min(going.completed + 1, going.units)} of ${going.units}` : kind.doing }];
    }
    if (main?.status === "done" && mine.every((s) => s.status === "done")) {
      const times = mine.flatMap((s: StageView) => (s.startedAt === undefined || s.endedAt === undefined ? [] : [[s.startedAt, s.endedAt] as const]));
      const ms = times.length === 0 ? 0 : Math.max(...times.map((t) => t[1])) - Math.min(...times.map((t) => t[0]));
      return [{ ...step, status: "done", line: `done · ${took(ms)}` }];
    }
    return [{ ...step, status: "waiting", line: "waiting" }];
  });
}

/** The same cards from a run alone: a film in the chat may be older than the recipe beside it. */
const stepsOfRun = (run: RunView): Step[] => stepsOf({
  id: run.runId, wires: [],
  nodes: run.stages.map((s) => ({ id: s.stage, on: s.status !== "skipped", pure: false, tools: [], offered: [], settings: [], takes: [] })),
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

/** Tools by the name a person knows them by. One not listed is its own short name. */
const TOOLS: Record<string, string> = {
  "sdcpp/minimax-h3": "MiniMax H3", "comfy/workflow": "a ComfyUI workflow", "comfy/finish": "ComfyUI finish",
  "ollama/qwen": "Qwen", "mlx/maya2": "Maya", "mlx/kokoro": "Kokoro", "mlx/flux2-klein": "FLUX", "mlx/ace-step-1.5": "ACE-Step",
  "browser/hyperframes": "the browser renderer", "series/place": "the series' own pictures", "series/speaker": "whoever talks, cut from their sheet", fixture: "a file you gave",
};
export const plainTool = (id: string): string => TOOLS[id] ?? id.split("/").at(-1) ?? id;

/** The chat's reason with its node and tool said as the cards say them. A path keeps its slashes. */
export const plainReason = (says: string): string => says
  .replace(/\bThe ([a-z]+) node\b/gu, (all, id: string) => {
    const step = STEPS.find((s) => s.id === id || s.helpers?.includes(id));
    return step === undefined ? all : `The ${step.name} step`;
  })
  .replace(/(?<![\w/.:-])[a-z]\w*\/[a-z0-9][\w.-]*\w(?![\w/])/gu, plainTool);

/** A setting a person would say, in their words. */
function plainSetting(key: string, v: unknown): string | undefined {
  if (key === "takes" && typeof v === "number") return `${v} take${v === 1 ? "" : "s"}`;
  if (key === "quality" && (v === "preview" || v === "final")) return v === "preview" ? "preview size" : "full size";
  if (key === "steps" && typeof v === "number") return `${v} steps`;
  if (key === "voice" && typeof v === "string") return `voice ${v}`;
  return undefined;
}

/** A helper has no card, but turning one off is not turning its card off. */
const HELPERS: Record<string, string> = {
  stt: "Captions", lipsync: "Lip sync", motion: "Motion", judge: "Take picker", upscale: "Upscale", ingest: "Reading footage",
  shots: "Finding shots", transcribe: "Transcript", landmarks: "Face tracking", matte: "Cut-out", camera: "Camera tracking",
};
const plainNode = (id: string): string => STEPS.find((s) => s.id === id)?.name ?? HELPERS[id] ?? id;

function plainOp(op: RecipeOp, about: OpAbout | undefined): string {
  switch (op.op) {
    case "set": {
      const said = plainSetting(op.key, op.value) ?? `${op.key} ${String(op.value)}`;
      const was = about?.was;
      // "1 take (was 2)": the noun is said already.
      const before = op.key === "takes" || typeof was === "object" ? was : plainSetting(op.key, was) ?? was;
      const old = before === undefined || typeof before === "object" ? "" : ` (was ${String(before)})`;
      return `${about?.node === undefined ? plainTool(op.provider) : plainNode(about.node)}: ${said}${old}`;
    }
    case "tool": return `${plainNode(op.node)}: ${op.tools.filter((t) => t !== "none").map(plainTool).join(", then ") || "off"}`;
    case "off": case "on": return `${plainNode(op.node)} ${op.op}`;
    case "wire": return `${plainNode(op.from)} goes into ${plainNode(op.to)}`;
    case "unwire": return `${plainNode(op.from)} no longer goes into ${plainNode(op.to)}`;
  }
}

/** A recipe change as the cards say it: "Video: 1 take (was 2) · next film about 4.7 units a minute". */
export function plainOps(ops: ReadonlyArray<RecipeOp>, about: ReadonlyArray<OpAbout> | undefined, units: number | undefined): string[] {
  const cost = units === undefined ? "" : ` · next film ${spent(units)}${units === 0 ? "" : " a minute"}`;
  return ops.map((op, i) => plainOp(op, about?.[i]) + (i === ops.length - 1 ? cost : ""));
}

/** "Video: MiniMax H3 · 1 take · preview size". The settings a person would say; the rest are in the form below it. */
export function plainSummary(name: string, node: RecipeNode): string {
  if (node.pure) return `${name}: done by the studio itself`;
  if (!node.on || node.tools[0] === undefined) return `${name}: off`;
  const v = node.settings[0]?.values ?? {};
  const said = ["takes", "quality", "steps", "voice"].flatMap((k) => plainSetting(k, v[k]) ?? []);
  return [`${name}: ${plainTool(node.tools[0])}`, ...said].join(" · ");
}
