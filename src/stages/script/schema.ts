import { z } from "zod";

export const ScriptIn = z.strictObject({
  topic: z.string().min(1),
  targetMinutes: z.number().positive(),
  /**
   * Reference material the script must stick to. A 7B model writes fluent, confident,
   * wrong history unaided — it put Hillary and Tenzing at the South Col in 1924 — so
   * for anything factual this is the difference between a draft and a liability.
   * Hashed into the unit identity: edit the sources and only the script regenerates.
   */
  sources: z.string().default(""),
});
export const ScriptOut = z.strictObject({ title: z.string().min(1), body: z.string().min(1) });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { script: { in: z.infer<typeof ScriptIn>; out: z.infer<typeof ScriptOut> } }
}
