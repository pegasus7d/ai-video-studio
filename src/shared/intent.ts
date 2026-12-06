import { parseInstruction, type ShotFacts } from "@shared/edit-parse.ts";
import type { EditOp } from "@core/edits.ts";

/**
 * One text box, many jobs: generate a video, edit a shot, show something, explain
 * something. This decides which, deterministically, with no model.
 *
 * It runs FIRST and the model is asked only what is left, for a reason specific to
 * this machine: a render holds FLUX's 6.5 GB for ten to thirty minutes and qwen's
 * 4.8 GB will not fit beside it (the Governor's budget is 11 GB). So a model-based
 * router is unavailable most of the time someone is looking at the screen, and
 * whatever this handles unaided is what the product actually feels like.
 *
 * `unknown` is a real answer, not a failure. A false positive costs a render and
 * then a bisect to find which instruction caused it; a miss costs one clarifying
 * sentence.
 */
export interface IntentContext {
  /** Shots of the run being edited, if any. Empty when there is nothing to edit. */
  readonly shots: ReadonlyArray<ShotFacts>;
  /** Whether the thread is standing on a run at all. */
  readonly hasRun: boolean;
}

export type Intent =
  | { kind: "generate"; topic: string; animated: boolean }
  | { kind: "edit"; op: EditOp }
  | { kind: "render" }
  | { kind: "frames" }
  | { kind: "shots" }
  | { kind: "undo" }
  | { kind: "explain" }
  | { kind: "unknown" };

/** `make a video about X`, `/run X`. The topic is what follows, never the whole line. */
const GENERATE = [
  /^\/run\s+(.+)$/iu,
  /^(?:please\s+)?(?:make|create|generate|build)\s+(?:me\s+)?(?:a|an)?\s*(?:animated|moving|kinetic)?\s*(?:short|video|documentary|film|clip|animation)?\s*(?:with\s+motion\s+graphics\s*)?(?:about|on|covering)\s+(.+)$/iu,
] as const;

/**
 * The words that mean "draw this, do not photograph it".
 *
 * Matched only BEFORE the topic, which is the whole subtlety: "a video about the
 * history of animation" is a film about animation made of stills, and routing it
 * to the browser renderer because the word appears would be a twenty-minute
 * mistake nobody could explain.
 */
const ANIMATED = /^(?:please\s+)?(?:make|create|generate|build)\s+(?:me\s+)?(?:a|an)?\s*(?:(animated|moving|kinetic)\b|(?:[a-z]+\s+)??(animation)\b|.*?\b(motion\s+graphics)\b)/iu;

const SHOW_FRAMES = /^\/frames$|\b(?:show|see|view)\b.*\bframes?\b/iu;
const SHOW_SHOTS = /^\/shots$|\b(?:show|see|list|view)\b.*\bshots?\b/iu;
const RENDER = /^\/render$|^(?:render|go ahead|do it|ship it)\b|^render it\b/iu;
const UNDO = /^\/undo$|^undo\b/iu;
const EXPLAIN = /^\/why$|\b(?:why|how long)\b.*\b(?:slow|take|took)\b|\bwhy is this slow\b/iu;

export function routeIntent(input: string, ctx: IntentContext): Intent {
  const t = input.trim();
  if (t === "") return { kind: "unknown" };

  // Generation first: "make a video about X" names a shot number often enough
  // ("about shot glasses") that letting the edit parser see it first would be wrong.
  for (const pattern of GENERATE) {
    const m = pattern.exec(t);
    const topic = m?.[1]?.trim();
    if (topic !== undefined && topic !== "") {
      // Only the words BEFORE the topic choose the renderer. "a video about the
      // history of animation" is a film about animation, made of stills.
      return { kind: "generate", topic, animated: ANIMATED.test(t.slice(0, t.length - topic.length)) };
    }
  }

  // Everything below acts on a run. Without one they are not those intents at all —
  // "render it" with nothing to render is a misunderstanding, not a command.
  if (!ctx.hasRun) return { kind: "unknown" };

  if (UNDO.test(t)) return { kind: "undo" };
  if (RENDER.test(t)) return { kind: "render" };
  if (SHOW_FRAMES.test(t)) return { kind: "frames" };
  if (SHOW_SHOTS.test(t)) return { kind: "shots" };
  if (EXPLAIN.test(t)) return { kind: "explain" };

  // Last, because it is the most specific: it already refuses anything without a
  // shot number and a parseable change, and that refusal is what we want to inherit.
  const op = parseInstruction(t, ctx.shots);
  return op === undefined ? { kind: "unknown" } : { kind: "edit", op };
}
