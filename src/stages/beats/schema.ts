import { z } from "zod";
import { FEELING } from "@shared/feeling.ts";
import { Gesture } from "@core/timeline-character.ts";

export const BeatsIn = z.strictObject({ body: z.string().min(1) });

/**
 * One unit in, the whole beat list out. The split itself is the provider's job — a Phase 2
 * LLM provider decides different boundaries than a sentence regex does, and that choice is
 * exactly what the provider seam is for. Downstream stages fan out one unit per beat.
 */
export const BeatsOut = z.strictObject({
  beats: z.array(z.strictObject({
    index: z.number().int().nonnegative(),
    text: z.string().min(1),
    imagePrompt: z.string().optional(),
    /** The look appended to `imagePrompt` (". <style>"): recorded so image-to-video can leave it out (ADR 0030). */
    style: z.string().optional(),
    /** What the narrator does on this line, when the film has one (plan 07 §4.3). */
    gesture: Gesture.optional(),
    /** No valid description came back for this line: `imagePrompt` is the topic as one photograph, and motion skips it. */
    fallback: z.literal(true).optional(),
    /**
     * A shot of a series, painted whole by MiniMax H3 (ADR 0043): its prompt, what it should show in a plain
     * sentence, and its reference pictures in the prompt's <Picture N> order: the cast, then the place.
     */
    shot: z.strictObject({
      prompt: z.string().min(1), about: z.string().min(1), refs: z.array(z.string().min(1)).min(1).max(3),
      /**
       * A shot of a film whose characters talk (ADR 0044): nobody narrates over it. With `voice`, `text` is the line said in
       * the picture, in that voice, by `who`, changed as `style` says and with this line's feeling (ADR 0053); without, nobody speaks and `text` is what is seen.
       */
      talk: z.strictObject({ who: z.string().min(1).optional(), voice: z.string().min(1).optional(), style: z.string().min(1).optional(), ...FEELING, keys: z.array(z.string().min(1)).optional() }).optional(),
      /** A shot of an episode's scene (ADR 0056): the picture it opens on; whether it stays a still, never painted; and how long it is without a line. */
      start: z.string().min(1).optional(), still: z.literal(true).optional(), seconds: z.number().positive().optional(),
      /** Another go at painting this shot; absent: the first. */
      take: z.number().int().min(2).optional(),
      /** The series' own narrator (ADR 0051), when its cast names a voice or a style for them. */
      narrator: z.strictObject({ voice: z.string().min(1).optional(), style: z.string().min(1).optional() }).optional(),
    }).optional(),
  })).min(1),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { beats: { in: z.infer<typeof BeatsIn>; out: z.infer<typeof BeatsOut> } }
}
