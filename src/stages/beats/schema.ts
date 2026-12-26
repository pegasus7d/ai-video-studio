import { z } from "zod";
import { Gesture } from "@core/timeline-character.ts";
import { SubjectPick } from "@shared/subject-library.ts";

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
    /** The 3D animal drawn over this shot (ADR 0033); `imagePrompt` is then the place without it. */
    subject: SubjectPick.optional(),
    /**
     * A shot of a series, painted whole by MiniMax H3 (ADR 0041): its prompt, what it should show in a plain
     * sentence, and its reference pictures in the prompt's <Picture N> order: the cast, then the place.
     */
    shot: z.strictObject({ prompt: z.string().min(1), about: z.string().min(1), refs: z.array(z.string().min(1)).min(1).max(3) }).optional(),
  })).min(1),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { beats: { in: z.infer<typeof BeatsIn>; out: z.infer<typeof BeatsOut> } }
}
