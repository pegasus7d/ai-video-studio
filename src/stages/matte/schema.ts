import type { z } from "zod";
import { ClipIn, MatteOut } from "@shared/tracks.ts";

/** One clip in, its measurement out (plan 07 §4.7). The shapes live in `shared/tracks.ts`. */
export const MatteIn = ClipIn;
export { MatteOut };

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    matte: { in: z.infer<typeof MatteIn>; out: z.infer<typeof MatteOut> };
  }
}
