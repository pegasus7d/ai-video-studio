import type { z } from "zod";
import { CameraOut, ClipIn } from "@shared/tracks.ts";

/** One clip in, its camera path out (plan 07 §4.7, S14). The shapes live in `shared/tracks.ts`. */
export const CameraIn = ClipIn;
export { CameraOut };

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    camera: { in: z.infer<typeof CameraIn>; out: z.infer<typeof CameraOut> };
  }
}
