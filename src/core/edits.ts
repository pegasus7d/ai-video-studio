import { z } from "zod";
import { KenBurnsRect } from "@core/timeline.ts";
import { Captions } from "@core/config/profile.schema.ts";
import { CLIP_OPS, CLIP_OP_NAMES, ClipOp } from "@core/clip-ops.ts";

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

/** How far a preset travels, as the largest change of any rect edge: zoomIn's is 0.16. */
const reach = (p: MotionPreset): number => {
  const { from, to } = MOTION[p];
  return Math.max(...(["x", "y", "w", "h"] as const).map((k) => Math.abs(to[k] - from[k])));
};

/**
 * A preset pushed to travel `push` of the frame: each rect's offset from the full frame,
 * scaled. Stays inside the frame because every preset does (x + w <= 1 scales with it).
 */
export function pushed(p: MotionPreset, push: number): { from: KenBurnsRect; to: KenBurnsRect } {
  const k = reach(p) === 0 ? 0 : push / reach(p);
  const scale = (r: KenBurnsRect): KenBurnsRect =>
    ({ x: r.x * k, y: r.y * k, w: 1 - (1 - r.w) * k, h: 1 - (1 - r.h) * k });
  return { from: scale(MOTION[p].from), to: scale(MOTION[p].to) };
}
const MOTION_NAMES = Object.keys(MOTION) as [MotionPreset, ...MotionPreset[]];

const shotId = z.string().min(1);

/**
 * What `title` may draw as, and the block variable its text fills (ADR 0022). An enum,
 * not any block id: a title is one line of text, and only these blocks have one.
 */
export const TITLE_AS = { "title-card": "title", "lower-third": "name", quote: "text" } as const;
const TITLE_NAMES = Object.keys(TITLE_AS) as [keyof typeof TITLE_AS, ...Array<keyof typeof TITLE_AS>];
const BlockParams = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));
const OverlayPlacement = z.strictObject({
  /** A block id from `compositions/blocks/` (find_block lists them). */
  block: z.string().min(1),
  /** Film seconds where it starts, and how long it runs. */
  at: z.number().nonnegative().finite(),
  seconds: z.number().positive().finite(),
  params: BlockParams.default({}),
});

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
  z.strictObject({
    op: z.literal("motion"), shot: shotId, preset: z.enum(MOTION_NAMES),
    /**
     * How far the move travels, as a fraction of the frame, in place of the preset's own.
     * Set by `fixFor`, which sizes it to the shot: a preset's travel is fixed, and a fixed
     * push across a long shot is invisible. Capped at half the frame — deeper is soft.
     */
    push: z.number().min(0.01).max(0.5).optional(),
  }),
  z.strictObject({ op: z.literal("level"), shot: shotId, gainDb: z.number().min(-60).max(12) }),
  /** Image-to-video on this shot (ADR 0027), or `on: false` to keep it a still whatever the level. */
  z.strictObject({ op: z.literal("animate"), shot: shotId, on: z.boolean().default(true) }),
  z.strictObject({ op: z.literal("overlay"), ...OverlayPlacement.shape }),
  z.strictObject({ op: z.literal("title"), shot: shotId, text: z.string().min(1), as: z.enum(TITLE_NAMES).default("title-card") }),
  /** The whole film's captions, drawn or not. `caption` changes the words of one. */
  z.strictObject({ op: z.literal("captions"), show: Captions }),
] as const;
/** An op on a narrated film: its shots, plus blocks placed in film time. */
export const NarratedOp = z.discriminatedUnion("op", SHOT_OPS);
export type NarratedOp = z.infer<typeof NarratedOp>;

/** Either vocabulary: narrated ops, or clip ops (`clip-ops.ts`) for footage. */
export const EditOp = z.discriminatedUnion("op", [...SHOT_OPS, ...CLIP_OPS]);
export type EditOp = z.infer<typeof EditOp>;
/** Every narrated op that names a shot: not `overlay` (film time) nor `captions` (the whole film). */
export type ShotOp = Exclude<NarratedOp, { op: "overlay" | "captions" }>;
const CLIP_NAMES: ReadonlySet<string> = new Set(CLIP_OP_NAMES);
export const isClipOp = (op: EditOp): op is ClipOp => CLIP_NAMES.has(op.op);

/** The folded document the pipeline reads. Hashed into compose's input. */
export const Edits = z.strictObject({
  shots: z.record(shotId, z.strictObject({
    seconds: z.number().positive().optional(),
    cut: z.literal(true).optional(),
    from: KenBurnsRect.optional(),
    to: KenBurnsRect.optional(),
    gainDb: z.number().optional(),
    animate: z.boolean().optional(),
  })).default({}),
  captions: z.record(shotId, z.record(z.string(), z.strictObject({
    was: z.string(),
    text: z.string().min(1),
  }))).default({}),
  // Optional, never defaulted: Edits is hashed into compose's input, and an empty key
  // here would move the artifactId of every film that has no block in it.
  overlays: z.array(OverlayPlacement).optional(),
  titles: z.record(shotId, z.strictObject({ text: z.string().min(1), as: z.enum(TITLE_NAMES) })).optional(),
  /**
   * A footage film's clip ops, in order. Optional for the same reason.
   * ponytail: kept as the log itself, not folded; two logs reaching one cut are two hashes.
   */
  clips: z.array(ClipOp).optional(),
  showCaptions: Captions.optional(),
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
  const overlays: Array<z.infer<typeof OverlayPlacement>> = [];
  const titles: Record<string, { text: string; as: keyof typeof TITLE_AS }> = {};
  const clips: ClipOp[] = [];
  let showCaptions: Captions | undefined;

  for (const op of log) {
    if (isClipOp(op)) { clips.push(op); continue; }
    if (op.op === "captions") { showCaptions = op.show; continue; }
    // Placed in film time, not on a shot: overlays stack in the order they were asked for.
    if (op.op === "overlay") { overlays.push({ block: op.block, at: op.at, seconds: op.seconds, params: op.params }); continue; }
    const shot = (shots[op.shot] ??= {});
    switch (op.op) {
      case "retime": shot["seconds"] = op.seconds; break;
      // A cut replaces everything else on that shot: retiming a shot you then delete
      // is not an instruction worth carrying, and keeping it invites a later op to
      // resurrect half of it.
      case "cut": shots[op.shot] = { cut: true }; delete captions[op.shot]; delete titles[op.shot]; break;
      case "title": if (shot["cut"] !== true) titles[op.shot] = { text: op.text, as: op.as }; break;
      case "motion": {
        const m = op.push === undefined ? MOTION[op.preset] : pushed(op.preset, op.push);
        shot["from"] = m.from; shot["to"] = m.to; break;
      }
      case "level": shot["gainDb"] = op.gainDb; break;
      case "animate": if (shot["cut"] !== true) shot["animate"] = op.on; break;
      case "caption": {
        if (shot["cut"] === true) break;
        ((captions[op.shot] ??= {}))[String(op.ordinal)] = { was: op.was, text: op.text };
        break;
      }
    }
    // An op that touched nothing leaves no empty key behind, so "no edits" is {}.
    if (Object.keys(shots[op.shot] ?? {}).length === 0) delete shots[op.shot];
  }
  return Edits.parse({
    shots, captions,
    ...(overlays.length > 0 ? { overlays } : {}),
    ...(Object.keys(titles).length > 0 ? { titles } : {}),
    ...(clips.length > 0 ? { clips } : {}),
    ...(showCaptions === undefined ? {} : { showCaptions }),
  });
}
