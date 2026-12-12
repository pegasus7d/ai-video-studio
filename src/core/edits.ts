import { z } from "zod";
import { KenBurnsRect } from "@core/timeline.ts";
import { CLIP_OPS, ClipOp } from "@core/clip-ops.ts";

/**
 * What a person can change about a generated video, as typed values.
 *
 * The vocabulary is borrowed from the verbs an editor already has — retime, cut,
 * level — narrowed to what THIS IR can express. A shot's position is not editable
 * because shots are placed by narration (`compose/build.ts` walks one cursor), and
 * speech cannot be trimmed because `AudioTrack` has no in-point. Offering verbs the
 * IR cannot honour would be worse than offering fewer.
 *
 * The hard rule: an op is a validated value, never a free-form mutation of the
 * Timeline. HyperFrames Studio has its agent rewrite the composition's HTML directly;
 * that is the failure mode this schema exists to avoid, because a confidently wrong
 * model should produce a REJECTED op rather than a corrupt video.
 */

/**
 * Ken Burns presets. The model picks a name; it never emits coordinates.
 *
 * Numbers chosen to stay inside the source frame under `KenBurnsRect`'s own refinement
 * (x + w <= 1), so every preset is renderable by construction rather than by luck.
 */
export const MOTION = {
  still: { from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } },
  zoomIn: { from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 } },
  zoomOut: { from: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 }, to: { x: 0, y: 0, w: 1, h: 1 } },
  panLeft: { from: { x: 0.12, y: 0.04, w: 0.88, h: 0.92 }, to: { x: 0, y: 0.04, w: 0.88, h: 0.92 } },
  panRight: { from: { x: 0, y: 0.04, w: 0.88, h: 0.92 }, to: { x: 0.12, y: 0.04, w: 0.88, h: 0.92 } },
} as const satisfies Record<string, { from: z.input<typeof KenBurnsRect>; to: z.input<typeof KenBurnsRect> }>;

export type MotionPreset = keyof typeof MOTION;
const MOTION_NAMES = Object.keys(MOTION) as [MotionPreset, ...MotionPreset[]];

const shotId = z.string().min(1);

/**
 * One instruction, resolved to a shot.
 *
 * `retime` takes an ABSOLUTE duration rather than a delta. Borrowed from HyperFrames'
 * prompting guidance and it holds here for the same reason: "shot 3 = 7 seconds" lands
 * in one pass, while "a bit longer" invites a second guess and then a third.
 */
const SHOT_OPS = [
  z.strictObject({ op: z.literal("retime"), shot: shotId, seconds: z.number().positive().finite() }),
  z.strictObject({ op: z.literal("cut"), shot: shotId }),
  z.strictObject({
    op: z.literal("caption"),
    shot: shotId,
    ordinal: z.number().int().nonnegative(),
    /** The text as it stands. If it no longer matches, the edit is dropped, not guessed. */
    was: z.string(),
    text: z.string().min(1),
  }),
  z.strictObject({ op: z.literal("motion"), shot: shotId, preset: z.enum(MOTION_NAMES) }),
  z.strictObject({ op: z.literal("level"), shot: shotId, gainDb: z.number().min(-60).max(12) }),
] as const;
/** An op on a narrated film's shots. */
export const ShotOp = z.discriminatedUnion("op", SHOT_OPS);
export type ShotOp = z.infer<typeof ShotOp>;

/** Either vocabulary: shot ops for narrated films, clip ops (`clip-ops.ts`) for footage. */
export const EditOp = z.discriminatedUnion("op", [...SHOT_OPS, ...CLIP_OPS]);
export type EditOp = z.infer<typeof EditOp>;
export const isClipOp = (op: EditOp): op is ClipOp => !("shot" in op);

/** The folded document the pipeline reads. Hashed into compose's input. */
export const Edits = z.strictObject({
  shots: z.record(shotId, z.strictObject({
    seconds: z.number().positive().optional(),
    cut: z.literal(true).optional(),
    from: KenBurnsRect.optional(),
    to: KenBurnsRect.optional(),
    gainDb: z.number().optional(),
  })).default({}),
  captions: z.record(shotId, z.record(z.string(), z.strictObject({
    was: z.string(),
    text: z.string().min(1),
  }))).default({}),
  /**
   * A footage film's clip ops, in order. Optional rather than defaulted, so every
   * narrated film's document — and so its compose hash — is what it was.
   * ponytail: kept as the log itself, not folded; two logs reaching one cut are two hashes.
   */
  clips: z.array(ClipOp).optional(),
});
export type Edits = z.infer<typeof Edits>;

/**
 * Fold an ordered log into the document.
 *
 * Canonical: two logs that reach the same state produce the same object, so
 * `hashJson` gives them the same compose identity. That is what makes undo cheap —
 * stepping back to a state already rendered is a cache hit, not a re-render.
 */
export function foldLog(log: ReadonlyArray<EditOp>): Edits {
  const shots: Record<string, Record<string, unknown>> = {};
  const captions: Record<string, Record<string, { was: string; text: string }>> = {};
  const clips: ClipOp[] = [];

  for (const op of log) {
    if (isClipOp(op)) { clips.push(op); continue; }
    const shot = (shots[op.shot] ??= {});
    switch (op.op) {
      case "retime": shot["seconds"] = op.seconds; break;
      // A cut replaces everything else on that shot: retiming a shot you then delete
      // is not an instruction worth carrying, and keeping it invites a later op to
      // resurrect half of it.
      case "cut": shots[op.shot] = { cut: true }; delete captions[op.shot]; break;
      case "motion": shot["from"] = MOTION[op.preset].from; shot["to"] = MOTION[op.preset].to; break;
      case "level": shot["gainDb"] = op.gainDb; break;
      case "caption": {
        if (shot["cut"] === true) break;
        ((captions[op.shot] ??= {}))[String(op.ordinal)] = { was: op.was, text: op.text };
        break;
      }
    }
    // An op that touched nothing leaves no empty key behind, so "no edits" is {}.
    if (Object.keys(shots[op.shot] ?? {}).length === 0) delete shots[op.shot];
  }
  return Edits.parse({ shots, captions, ...(clips.length === 0 ? {} : { clips }) });
}
