import { z } from "zod";

export const Ms = z.number().int().nonnegative();
/** Where each shot of the plan is in the film. */
export const Placed = z.strictObject({ index: Ms, startMs: Ms, durationMs: Ms });

export const SceneFinding = z.strictObject({
  /** `wrong`: the film is not joined with it. `look`: somebody should. */
  level: z.enum(["wrong", "look"]), atMs: Ms, shot: Ms.optional(), what: z.string().min(1),
});
export type SceneFinding = z.infer<typeof SceneFinding>;

/** What is known of a finished scene (ADR 0056): the `check` stage makes it and the join reads it. */
export const SceneChecked = z.strictObject({
  /** The same film with its sound at the loudness every scene has. */
  videoPath: z.string().min(1), durationMs: Ms,
  /** Measured on that file. */
  lufs: z.number(), peakDb: z.number(),
  shots: z.array(Placed), findings: z.array(SceneFinding),
  /** A frame a second, for looking at every shot at once. */
  sheetPath: z.string().min(1).optional(),
});
export type SceneChecked = z.infer<typeof SceneChecked>;
