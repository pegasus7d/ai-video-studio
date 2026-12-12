import type { z } from "zod";
import { ClipIn, DepthOut } from "@shared/tracks.ts";

/** One clip in, its relative depth out (plan 07 §4.7, S14). Off unless a profile routes it. */
export const DepthIn = ClipIn;
export { DepthOut };

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    depth: { in: z.infer<typeof DepthIn>; out: z.infer<typeof DepthOut> };
  }
}
