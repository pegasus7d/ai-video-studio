import { z } from "zod";

/** Deferred to Phase 2; routed to `none`. The video is watchable without it. */
export const UpscaleIn = z.strictObject({ imagePath: z.string().min(1), scale: z.number().positive() });
export const UpscaleOut = z.strictObject({ imagePath: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive() });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { upscale: { in: z.infer<typeof UpscaleIn>; out: z.infer<typeof UpscaleOut> } }
}
