import { z } from "zod";
import { Timeline } from "@core/timeline.ts";

export const RenderIn = z.strictObject({
  timeline: Timeline,
  /** `blockFilesHash` of the blocks the film draws; absent when it draws none, so no other key moves. */
  blocks: z.string().optional(),
  /** `lookFilesHash`: brand kits, vendored faces and the page runtime, which a browser render is drawn with. */
  look: z.string().optional(),
});
export const RenderOut = z.strictObject({
  videoPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  bytes: z.number().int().positive(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { render: { in: z.infer<typeof RenderIn>; out: z.infer<typeof RenderOut> } }
}
