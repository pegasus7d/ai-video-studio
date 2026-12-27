import { z } from "zod";

/**
 * What a film of a series opens with (ADR 0052), joined on by the renderer: the story's first `hookMs`, the series'
 * intro, this episode's title card, then the rest. Files are named by content (`storedRefs`), so a changed clip is a new film.
 */
export const Opening = z.strictObject({ intro: z.string().min(1), card: z.string().min(1).optional(), hookMs: z.number().int().nonnegative() });
export type Opening = z.infer<typeof Opening>;
