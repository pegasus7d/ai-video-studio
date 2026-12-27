import { z } from "zod";

/** One thing for a dropped-in workflow to work on (ADR 0049): a picture, a clip or a sound, and which it is. */
export const WorkflowIn = z.strictObject({
  file: z.string().min(1),
  medium: z.enum(["picture", "clip", "sound"]),
});

/** The same kind of thing back, under the name its kind's own output uses, so it can stand where the first one stood. */
export const WorkflowOut = z.strictObject({
  imagePath: z.string().min(1).optional(),
  clipPath: z.string().min(1).optional(),
  audioPath: z.string().min(1).optional(),
}).refine((o) => Object.values(o).filter((v) => v !== undefined).length === 1, "one file, under one name");

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    workflow: { in: z.infer<typeof WorkflowIn>; out: z.infer<typeof WorkflowOut> };
  }
}
