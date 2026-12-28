import { z } from "zod";
import { Timeline, Measured, Word } from "@core/timeline.ts";
import { Captions } from "@core/config/profile.schema.ts";
import { ClipOp } from "@core/clip-ops.ts";
import { Gesture } from "@core/timeline-character.ts";

/**
 * `compose` is PURE — no provider (ADR 0005). Its input carries the assembled upstream
 * data rather than references, so the unit's inputHash changes whenever any upstream
 * artifact does. That is what makes compose and render go stale automatically, with no
 * invalidation bookkeeping anywhere.
 */
export const ComposeIn = z.strictObject({
  canvas: z.strictObject({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
  }),
  beats: z.array(z.strictObject({
    index: z.number().int().nonnegative(),
    text: z.string().min(1),
    /** Both absent in a film whose characters talk (ADR 0044): the clip has the voice, and `words` are timed on it. */
    audioAsset: z.string().min(1).optional(),
    audioDurationMs: z.number().int().positive().optional(),
    imageAsset: z.string().min(1),
    words: z.array(z.strictObject({
      word: z.string().min(1),
      startMs: z.number().int().nonnegative(),
      endMs: z.number().int().nonnegative(),
    })),
    /** Character films only, so every other film's inputHash is what it was. */
    mouth: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().min(0).max(3)])).optional(),
    gesture: Gesture.optional(),
    /** A shot of an episode's scene (ADR 0056): how long it is without a line, and quiet before and after the one it has. */
    seconds: z.number().positive().optional(), airMs: z.tuple([z.number().int(), z.number().int()]).optional(),
  })),
  /** The rig the narrator is drawn as, from the `lipsync` artifacts; absent for every other film. */
  character: z.string().min(1).optional(),
  assets: z.record(z.string().min(1), z.string().min(1)),
  /**
   * A music bed under the whole film, when a music provider made one.
   *
   * Optional, so a profile routing `music: [none]` produces exactly the film
   * it produced before — and so the unit's inputHash is unchanged for every
   * run that has no bed, which is what keeps the cache honest.
   */
  bed: z.strictObject({
    assetId: z.string().min(1),
    gainDb: z.number(),
  }).optional(),
  /** The sound effects and where they go (ADR 0055); absent in a film without any, so its inputHash is what it was. */
  sounds: z.array(z.strictObject({
    assetId: z.string().min(1), durationMs: z.number().int().positive(), lufs: z.number(), loops: z.boolean(),
    first: z.number().int().nonnegative(), last: z.number().int().nonnegative(), atMs: z.number().int().nonnegative(), gainDb: z.number(),
  })).min(1).optional(),
  /**
   * A beat of picture before the first word, and after the last.
   *
   * In the INPUT rather than defaulted inside the fold, so the unit's
   * inputHash moves when they change. A default hidden in the fold would make
   * a re-run reuse a timeline built under the old numbers — the stale-reuse
   * bug this repo has already shipped once.
   */
  leadInMs: z.number().int().min(0).default(0),
  tailMs: z.number().int().min(0).default(0),
  /** Whether `render` draws the words; the Timeline has them either way. */
  captions: Captions.optional(),
  /**
   * A footage project's clips, in order (ADR 0023). Absent for every narrated film, so
   * no existing input hash moves; present, the fold is `buildFootage` and `beats` is empty.
   */
  clips: z.array(z.strictObject({
    assetId: z.string().min(1),
    /** The file it was supplied as (S7): the listing shows it, because it is what a person calls the clip. */
    name: z.string().min(1).optional(),
    durationMs: z.number().int().positive(),
    hasAudio: z.boolean(),
    /** Its transcript, in source time, when `transcribe` ran (S7). */
    words: z.array(Word).optional(),
    measured: Measured.optional(),
  })).min(1).optional(),
  /** A footage film's clip edits (S7), replayed in order. Absent when there are none. */
  clipOps: z.array(ClipOp).optional(),
  /**
   * Per clip of a footage film (`clip-0000`), its resolved analyses, as paths in the
   * artifact store (ADR 0025). Present only when an `effect` clip op is placed, so no other
   * film's input hash moves; the matte's coverage rides along for `matte_flicker`.
   */
  analysis: z.record(z.string(), z.strictObject({
    landmarks: z.string().min(1).optional(),
    camera: z.string().min(1).optional(),
    /** The clip as seen (after rotation): where on the canvas its footage, and so its effect, is drawn. */
    size: z.strictObject({ width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
    matte: z.string().min(1).optional(),
    coverage: z.strictObject({ fps: z.number().positive(), coverage: z.array(z.number()) }).optional(),
  })).optional(),
}).refine((i) => i.beats.length > 0 || i.clips !== undefined, "compose needs beats to narrate or clips to lay out");

export const ComposeOut = z.strictObject({ timelinePath: z.string().min(1), timeline: Timeline, captions: Captions.optional() });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { compose: { in: z.infer<typeof ComposeIn>; out: z.infer<typeof ComposeOut> } }
}
