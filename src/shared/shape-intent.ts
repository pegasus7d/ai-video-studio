import { BRAIN_MODEL } from "@shared/brain.ts";
import { chat } from "@shared/ollama.ts";

/**
 * The video's shape, from the person's words — as minutes already are.
 *
 * `formatId` used to be `body.format ?? "long"` and the UI never sends one, so "make a
 * YouTube Short" rendered 16:9. Read only from the words BEFORE the topic, or a trailing
 * shape clause: "a video about vertical farming" is about farming, not a short.
 *
 * Two strengths. An orientation (vertical, portrait, 9:16 / landscape, 16:9) is what the
 * person wants the frame to be; a platform (short, reel, tiktok, story / youtube video)
 * only implies one. The orientation wins — "a landscape short" is landscape. Both
 * orientations at once is the one case the words cannot settle: `ask`, and the model
 * decides. Nothing said is 16:9, as before.
 */
export type Shape = "short" | "long";

const TALL = /\b(?:vertical|portrait)\b|\b9\s*[:x×]\s*16\b/iu;
const WIDE = /\b(?:landscape|horizontal|widescreen)\b|\b16\s*[:x×]\s*9\b/iu;
const TALL_PLATFORM = /\b(?:shorts?|reels?|tiktoks?|stor(?:y|ies))\b/iu;

/** ", vertical" / "in 9:16" at the end of the topic belongs to the brief, not the subject. */
export const SHAPE_TRAILING =
  /[,\s]+(?:in\s+)?(?:vertical|portrait|landscape|horizontal|widescreen|9\s*:\s*16|16\s*:\s*9)(?:\s+(?:format|mode))?\s*$/iu;

export function shapeIn(words: string): Shape | "ask" {
  const tall = TALL.test(words), wide = WIDE.test(words);
  if (tall && wide) return "ask";
  if (tall) return "short";
  if (wide) return "long";
  // A "YouTube Short" is a short; a "YouTube video", like nothing said, is 16:9.
  return TALL_PLATFORM.test(words) ? "short" : "long";
}

/**
 * The shape a message ABOUT CLIPS asks for, or nothing: then the clips' own shape is the
 * film's. Narrower than `shapeIn`: "a short crossfade" is not a Short, and "these reels" are the clips.
 */
export function orientationIn(words: string): Shape | undefined {
  const tall = TALL.test(words) || /\b(?:an?|one)\s+(?:\w+\s+)?(?:reel|tiktok|story)\b|\byoutube\s+short\b/iu.test(words);
  const wide = WIDE.test(words);
  return tall === wide ? undefined : tall ? "short" : "long";
}

/** "make it vertical", "turn it into a reel", "switch to 16:9". */
const RESHAPE =
  /^(?:make|turn|render|switch|change|convert|redo)\s+(?:it|this|the\s+(?:video|film))?\s*(?:to|into|as|in)?\s*(?:an?\s+)?((?:vertical|portrait|landscape|horizontal|widescreen|9\s*:\s*16|16\s*:\s*9|shorts?|reels?|tiktok)\b.*)$/iu;

export function reshapeIn(said: string): Shape | undefined {
  const m = RESHAPE.exec(said.trim());
  if (m === null) return undefined;
  const s = shapeIn(m[1] ?? "");
  return s === "ask" ? undefined : s;
}

/** An explicit format in the request is a decision; the words are a reading of one. */
export const formatFor = (explicit: string | undefined, words: Shape): string => explicit ?? words;

/** What the reply calls it, so the person can see it and correct it. */
export const shapeLabel = (format: string): string =>
  format === "short" ? "9:16 vertical" : format === "long" ? "16:9 landscape" : format;

/**
 * The model, only when the words contradict each other. Fails to 16:9 — today's
 * behaviour — rather than failing the request.
 */
export async function shapeByModel(said: string, model = BRAIN_MODEL): Promise<Shape> {
  try {
    const raw = await chat({
      model, temperature: 0, purpose: "shape",
      system: "You decide what shape a requested video should be: short (9:16 vertical) or long (16:9 landscape).",
      prompt: `Request: ${said}`,
      schema: { type: "object", properties: { format: { type: "string", enum: ["short", "long"] } }, required: ["format"] },
    });
    return (JSON.parse(raw) as { format?: unknown }).format === "short" ? "short" : "long";
  } catch {
    return "long";
  }
}
