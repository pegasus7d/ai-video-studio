import { z } from "zod";
import { PictureVerdict } from "@shared/picture-check.ts";

/**
 * One look at one finished picture (ADR 0036). A measurement, so it is an artifact of its
 * own (ADR 0025): read-only, nothing downstream depends on it.
 */
export const JudgeIn = z.strictObject({
  /** A still, or the clip one frame is read from. */
  path: z.string().min(1),
  at: z.enum(["still", "first", "last"]),
  /** What the film is about: "it spreads its wings" names no animal, the film does. */
  topic: z.string(),
  /** What this shot was asked to show. */
  prompt: z.string().min(1),
  noPeople: z.boolean(),
  /** A cast shot (ADR 0033), its plate or its clip: only people, lettering and a repeat count (ADR 0037). */
  plate: z.literal(true).optional(),
  /** The film's first accepted shot, or the still a clip was made from. */
  reference: z.string().min(1).optional(),
  /** The shot before, for the repeat check. */
  previous: z.string().min(1).optional(),
});

export const JudgeOut = PictureVerdict;

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    judge: { in: z.infer<typeof JudgeIn>; out: z.infer<typeof JudgeOut> };
  }
}
