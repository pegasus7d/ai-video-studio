import type { z } from "zod";
import { ClipIn, LandmarksOut } from "@shared/tracks.ts";

/** One clip in, its measurement out (plan 07 §4.7). The shapes live in `shared/tracks.ts`. */
export const LandmarksIn = ClipIn;
export { LandmarksOut };

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    landmarks: { in: z.infer<typeof LandmarksIn>; out: z.infer<typeof LandmarksOut> };
  }
}
