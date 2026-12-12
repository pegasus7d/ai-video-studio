import type { NarratedOp as EditOp, MotionPreset } from "@core/edits.ts";

/**
 * Turn a typed instruction into an edit, with no model involved.
 *
 * This runs FIRST and the LLM is asked only what is left over. Numbers and quoted
 * text are exactly where a 7B is weakest and a pattern is exact — the repo already
 * takes this stance in `shared/grounding.ts`, checking a model's claims mechanically
 * rather than trusting them.
 *
 * It returns `undefined` rather than a guess. "I cannot do this" is a useful answer;
 * a confidently wrong edit costs a render and then a bisect to find which instruction
 * caused it.
 */
export interface ShotFacts {
  readonly id: string;
  readonly startMs: number;
  readonly durationMs: number;
  /** The caption words of this shot, in order. Their index is the edit's ordinal. */
  readonly cues: ReadonlyArray<string>;
}

/**
 * Spoken numbers, because "two seconds longer" is how people type.
 *
 * Runs to thirty rather than ten: "make shot 3 twelve seconds" fell through to the
 * model the first time anyone typed into the editor, because the table stopped at ten
 * and every test had used "seven". A number a person would obviously say is not a
 * case for a 4.8 GB model.
 */
const WORDS: Record<string, number> = {
  a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, sixty: 60,
  half: 0.5,
};

const MOTION_WORDS: ReadonlyArray<readonly [RegExp, MotionPreset]> = [
  [/zoom\s*(?:in|into)/iu, "zoomIn"],
  [/zoom\s*out/iu, "zoomOut"],
  [/pan\s*left/iu, "panLeft"],
  [/pan\s*right/iu, "panRight"],
  [/(?:hold\s*)?still|no\s*motion|freeze/iu, "still"],
];

/** One visible step. Small enough to repeat, large enough to hear. */
const LEVEL_STEP_DB = 3;

export function parseInstruction(
  text: string,
  shots: ReadonlyArray<ShotFacts>,
): EditOp | undefined {
  const t = text.trim();
  if (t === "") return undefined;

  // Every deterministic form names a shot. Without one there is nothing to resolve
  // mechanically, and guessing the target is the expensive mistake.
  const n = /\bshot\s+(\d+)/iu.exec(t);
  if (n === null) return undefined;
  const oneBased = Number(n[1]);
  // 1-based because that is what the UI shows; shot 0 is a typo, not the first shot.
  if (oneBased < 1 || oneBased > shots.length) return undefined;
  const shot = shots[oneBased - 1];
  if (shot === undefined) return undefined;

  return caption(t, shot)
    ?? cut(t, shot)
    ?? motion(t, shot)
    ?? level(t, shot)
    ?? retime(t, shot);
}

/** `change "forgot" to "lost"` — both words quoted, so nothing is inferred. */
function caption(t: string, shot: ShotFacts): EditOp | undefined {
  const m = /["“']([^"”']+)["”']\s*(?:to|→|->|with)\s*["“']([^"”']+)["”']/u.exec(t);
  if (m === null) return undefined;
  const [, was = "", next = ""] = m;
  // The ordinal is this word's position inside its OWN shot, and `was` is read from
  // the shot rather than from the instruction — an invented guard is no guard.
  const ordinal = shot.cues.findIndex((c) => c.toLowerCase() === was.toLowerCase());
  if (ordinal === -1) return undefined;
  return { op: "caption", shot: shot.id, ordinal, was: shot.cues[ordinal] ?? was, text: next };
}

/** Destructive, so the vocabulary is explicit rather than inferred from "get rid of". */
function cut(t: string, shot: ShotFacts): EditOp | undefined {
  return /\b(?:cut|delete|remove|drop)\b/iu.test(t) ? { op: "cut", shot: shot.id } : undefined;
}

function motion(t: string, shot: ShotFacts): EditOp | undefined {
  for (const [pattern, preset] of MOTION_WORDS) {
    if (pattern.test(t)) return { op: "motion", shot: shot.id, preset };
  }
  return undefined;
}

function level(t: string, shot: ShotFacts): EditOp | undefined {
  const explicit = /(-?\d+(?:\.\d+)?)\s*db\b/iu.exec(t);
  if (explicit !== null) return { op: "level", shot: shot.id, gainDb: Number(explicit[1]) };
  if (/\b(?:louder|turn\s*(?:it\s*)?up)\b/iu.test(t)) {
    return { op: "level", shot: shot.id, gainDb: LEVEL_STEP_DB };
  }
  if (/\b(?:quieter|softer|turn\s*(?:it\s*)?down)\b/iu.test(t)) {
    return { op: "level", shot: shot.id, gainDb: -LEVEL_STEP_DB };
  }
  return undefined;
}

/**
 * Absolute wins over relative when both could match, because an absolute target
 * lands in one pass — the guidance HyperFrames gives its own users, and it holds.
 * A relative target is resolved here against the shot's real duration, so what
 * reaches the pipeline is always absolute.
 */
function retime(t: string, shot: ShotFacts): EditOp | undefined {
  const amount = /(\d+(?:\.\d+)?|[a-z]+)\s*(?:s\b|secs?\b|seconds?\b)/iu.exec(t);
  if (amount === null) return undefined;
  const raw = amount[1] ?? "";
  const value = /^\d/u.test(raw) ? Number(raw) : WORDS[raw.toLowerCase()];
  if (value === undefined || !Number.isFinite(value)) return undefined;

  const current = shot.durationMs / 1000;
  const longer = /\b(?:longer|more|extend|hold)\b/iu.test(t);
  const shorter = /\b(?:shorter|less|tighter|trim)\b/iu.test(t);
  const seconds = longer ? current + value : shorter ? current - value : value;

  // A non-positive duration is a refusal, not a clamp to some minimum nobody asked for.
  if (seconds <= 0) return undefined;
  return { op: "retime", shot: shot.id, seconds: Math.round(seconds * 1000) / 1000 };
}
