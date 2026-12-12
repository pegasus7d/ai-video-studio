import { z } from "zod";

/**
 * The ambient-motion check (ADR 0030 addendum): does a picture hold something that moves
 * on its own without the scene changing? Only then is it worth a clip. Optional: `none`
 * (or no route) and every chosen picture is animated, as before.
 */
export const MotionIn = z.strictObject({
  /** The picture's number in the film, 1-based, for the note a person reads. */
  picture: z.number().int().positive(),
  /** What the picture shows: its image prompt without the look and without any event. */
  description: z.string().min(1),
});

export const MotionOut = z.strictObject({
  /** True: something in it moves on its own, so it gets a clip. */
  moves: z.boolean(),
  /** What moves ("smoke"); empty when nothing does. */
  what: z.string(),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    motion: { in: z.infer<typeof MotionIn>; out: z.infer<typeof MotionOut> };
  }
}
