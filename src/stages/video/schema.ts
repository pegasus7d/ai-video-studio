import { z } from "zod";

/** Optional by ADR 0014 — `none` is a legal terminal, so the video ships without this. */
export const VideoIn = z.strictObject({ prompt: z.string().min(1), durationMs: z.number().int().positive() });
export const VideoOut = z.strictObject({ clipPath: z.string().min(1), durationMs: z.number().int().positive() });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { video: { in: z.infer<typeof VideoIn>; out: z.infer<typeof VideoOut> } }
}
