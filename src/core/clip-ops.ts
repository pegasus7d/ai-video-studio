import { z } from "zod";
import { Transition } from "@core/timeline-elements.ts";

/**
 * What a person can change about a FOOTAGE film (plan 07 §4.4, S7), as typed values.
 *
 * The shot ops in `edits.ts` edit a narrated film of stills; these edit clips on a
 * base track that runs end to end. Each names its target by the stable id the clip
 * listing shows (`clip-0001`, `clip-0001.1` after a split, `pip-1` for an overlay), so
 * a model never guesses a target or a number of frames. Where a value is a position on
 * the canvas it is a NAMED slot, never coordinates.
 *
 * Times are source time where they name a point in the clip's own media (`trim`, a
 * `cut_words` range) and clip time where they name a point in what is on screen
 * (`split`, `place.fromMs`). The listing shows both.
 */
const clip = z.string().min(1);
const ms = z.number().int().nonnegative();

/** Picture-in-picture positions. A model picks a name; the numbers are ours. */
export const SLOTS = {
  bottomRight: { x: 0.64, y: 0.64, w: 0.32, h: 0.32 },
  bottomLeft: { x: 0.04, y: 0.64, w: 0.32, h: 0.32 },
  topRight: { x: 0.64, y: 0.04, w: 0.32, h: 0.32 },
  topLeft: { x: 0.04, y: 0.04, w: 0.32, h: 0.32 },
  left50: { x: 0, y: 0, w: 0.5, h: 1 },
  right50: { x: 0.5, y: 0, w: 0.5, h: 1 },
} as const;
export type Slot = keyof typeof SLOTS;
const SLOT_NAMES = Object.keys(SLOTS) as [Slot, ...Slot[]];

/** The moods the music providers know (ADR 0035); `shared/mood.ts` says what each asks of a model. */
export const MUSIC_MOODS = ["calm", "inspiring", "tense", "playful", "epic", "sad"] as const;

export const CLIP_OPS = [
  /** Move one edge of a clip to a point in its SOURCE. The clips after it ripple. */
  z.strictObject({ op: z.literal("trim"), clip, edge: z.enum(["start", "end"]), toMs: ms }),
  /** Two clips where there was one, `atMs` into it. The second is `<clip>.<n>`. */
  z.strictObject({ op: z.literal("split"), clip, atMs: z.number().int().positive() }),
  /** Reorder: put a clip after another, or first. */
  z.strictObject({ op: z.literal("move"), clip, after: z.string().min(1).describe("a clip id, or \"start\"") }),
  /** Take a clip (or an overlay) out; what follows closes up. */
  z.strictObject({ op: z.literal("delete"), clip }),
  /** Play faster or slower. Kept sound plays at 1x only, so a clip's sound goes when its speed changes. */
  z.strictObject({ op: z.literal("speed"), clip, rate: z.number().min(0.25).max(4) }),
  /** Picture-in-picture: a source shown over a clip, silent, in a named slot. */
  z.strictObject({
    op: z.literal("place"), asset: z.string().min(1), over: clip, slot: z.enum(SLOT_NAMES),
    fromMs: ms.default(0), seconds: z.number().positive().optional(),
  }),
  /** The boundary INTO a clip. Both clips play through it, so the film is `ms` shorter. */
  z.strictObject({
    op: z.literal("transition"), into: clip, kind: Transition.shape.kind,
    ms: z.number().int().min(80).max(1500).default(500),
  }),
  /** Hear a clip before it is seen (`ms` > 0), or after (`ms` < 0): J and L cuts. */
  z.strictObject({ op: z.literal("lead"), clip, ms: z.number().int().min(-1000).max(1000).refine((n) => Math.abs(n) >= 40, "under a frame") }),
  /** Keep or drop a clip's own sound, and its level: 0 is as loud as the other clips. */
  z.strictObject({ op: z.literal("audio"), clip, keep: z.boolean(), gainDb: z.number().min(-60).max(12).optional() }),
  /**
   * Cut by the transcript: "fillers" (um, uh…), "silences" (pauses over 0.6 s, cut to 0.25), the exact
   * words to remove, or a source range — refused if either end falls inside a word.
   */
  z.strictObject({
    op: z.literal("cut_words"), clip,
    remove: z.union([
      z.enum(["fillers", "silences"]),
      z.strictObject({ fromMs: ms, toMs: z.number().int().positive() }).refine((r) => r.toMs > r.fromMs, "a range ends after it starts"),
      z.string().min(1),
    ]),
  }),
  /**
   * A reactive block on a clip (plan 07 §4.7, S13, ADR 0025): bound by compose to the
   * clip's measured hands and matte, from `fromMs` of what is on screen. It changes no
   * clip; refused `no-track` when the clip's source has no resolved track (`checkEffect`).
   */
  z.strictObject({
    op: z.literal("effect"), clip, block: z.string().min(1), fromMs: ms, seconds: z.number().positive().finite(),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  }),
  /** Background music under the whole film, or none. It names no clip. `gainDb` 0 is the usual level, 6 louder, -6 quieter. */
  z.strictObject({
    op: z.literal("music"), on: z.boolean().default(true),
    gainDb: z.number().min(-24).max(12).optional(), mood: z.enum(MUSIC_MOODS).optional(),
  }),
] as const;

export const ClipOp = z.discriminatedUnion("op", CLIP_OPS);
export type ClipOp = z.infer<typeof ClipOp>;
/** Before defaults: what a caller may write. */
export type ClipOpInput = z.input<typeof ClipOp>;
export const CLIP_OP_NAMES = CLIP_OPS.map((o) => o.shape.op.value);
