import { z } from "zod";
import { Timeline } from "@core/timeline.ts";

export const RenderIn = z.strictObject({ timeline: Timeline });
export const RenderOut = z.strictObject({
  videoPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  bytes: z.number().int().positive(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { render: { in: z.infer<typeof RenderIn>; out: z.infer<typeof RenderOut> } }
}
