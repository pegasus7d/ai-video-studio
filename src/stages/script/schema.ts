import { z } from "zod";

export const ScriptIn = z.strictObject({ topic: z.string().min(1), targetMinutes: z.number().positive() });
export const ScriptOut = z.strictObject({ title: z.string().min(1), body: z.string().min(1) });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { script: { in: z.infer<typeof ScriptIn>; out: z.infer<typeof ScriptOut> } }
}
