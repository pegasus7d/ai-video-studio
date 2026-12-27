import { z } from "zod";
import { Opening } from "@core/opening.ts";
import { Timeline } from "@core/timeline.ts";

export const RenderIn = z.strictObject({
  timeline: Timeline,
  /** `blockFilesHash` of the blocks the film draws; absent when it draws none, so no other key moves. */
  blocks: z.string().optional(),
  /** `lookFilesHash`: brand kits, vendored faces and the page runtime, which a browser render is drawn with. */
  look: z.string().optional(),
  /** Absent for a film with no series intro, so no other key moves. */
  opening: Opening.optional(),
});
export const RenderOut = z.strictObject({
  videoPath: z.string().min(1),
  /** Of the file: the Timeline's length, plus the intro and the title card when the film has them. */
  durationMs: z.number().int().positive(),
  bytes: z.number().int().positive(),
});

declare module "@core/stage-kinds.ts" {
  interface StageKinds { render: { in: z.infer<typeof RenderIn>; out: z.infer<typeof RenderOut> } }
}
