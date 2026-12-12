import type { z } from "zod";
import { ClipIn, ShotsOut } from "@shared/tracks.ts";

/** One clip in, its measurement out (plan 07 §4.7). The shapes live in `shared/tracks.ts`. */
export const ShotsIn = ClipIn;
export { ShotsOut };

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    shots: { in: z.infer<typeof ShotsIn>; out: z.infer<typeof ShotsOut> };
  }
}
