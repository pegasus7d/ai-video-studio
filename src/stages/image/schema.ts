import { z } from "zod";

export const ImageIn = z.strictObject({ prompt: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive() });
export const ImageOut = z.strictObject({ imagePath: z.string().min(1), width: z.number().int().positive(), height: z.number().int().positive() });

declare module "@core/stage-kinds.ts" {
  interface StageKinds { image: { in: z.infer<typeof ImageIn>; out: z.infer<typeof ImageOut> } }
}
