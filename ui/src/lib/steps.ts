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

/** Tools by the name a person knows them by. One not listed is its own short name. */
const TOOLS: Record<string, string> = {
  "sdcpp/minimax-h3": "MiniMax H3", "comfy/workflow": "a ComfyUI workflow", "comfy/finish": "ComfyUI finish",
  "ollama/qwen": "Qwen", "mlx/maya2": "Maya", "mlx/kokoro": "kokoro", "mlx/flux2-klein": "FLUX", "mlx/ace-step-1.5": "ACE-Step",
  "browser/hyperframes": "the browser renderer", "series/place": "the series' own pictures", fixture: "a file you gave",
};
export const plainTool = (id: string): string => TOOLS[id] ?? id.split("/").at(-1) ?? id;

/** "Video: MiniMax H3 · 1 take · preview size". The settings a person would say; the rest are in the form below it. */
export function plainSummary(name: string, node: RecipeNode): string {
  if (node.pure) return `${name}: done by the studio itself`;
  if (!node.on || node.tools[0] === undefined) return `${name}: off`;
  const v = node.settings[0]?.values ?? {};
  const said = [
    typeof v["takes"] === "number" ? `${v["takes"]} take${v["takes"] === 1 ? "" : "s"}` : undefined,
    v["quality"] === "preview" ? "preview size" : v["quality"] === "final" ? "full size" : undefined,
    typeof v["steps"] === "number" ? `${v["steps"]} steps` : undefined,
    typeof v["voice"] === "string" ? `voice ${v["voice"]}` : undefined,
  ].filter((s) => s !== undefined);
  return [`${name}: ${plainTool(node.tools[0])}`, ...said].join(" · ");
}
