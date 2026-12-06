import { z } from "zod";
import { Timeline } from "@core/timeline.ts";

/**
 * `compose` is PURE — no provider (ADR 0005). It folds every upstream artifact into one
 * Timeline, which is the only thing render providers ever see.
 */
export const ComposeIn = z.strictObject({ formatId: z.string().min(1) });
export const ComposeOut = z.strictObject({ timelinePath: z.string().min(1), timeline: Timeline });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { compose: { in: z.infer<typeof ComposeIn>; out: z.infer<typeof ComposeOut> } }
}
