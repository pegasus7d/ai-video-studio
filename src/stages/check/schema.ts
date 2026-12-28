import { z } from "zod";
import { Placed, SceneChecked } from "@shared/scene-checked.ts";

/** A finished scene to be measured (ADR 0056): the file, and where its shots are in it. */
export const CheckIn = z.strictObject({
  videoPath: z.string().min(1),
  shots: z.array(Placed.extend({
    /** What was asked for, for the shots a model painted. */
    painted: z.strictObject({ clipPath: z.string().min(1), about: z.string().min(1) }).optional(),
  })),
});

export const CheckOut = SceneChecked;

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    check: { in: z.infer<typeof CheckIn>; out: z.infer<typeof CheckOut> };
  }
}
