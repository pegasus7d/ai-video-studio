import { z } from "zod";
import { Word } from "@core/timeline.ts";

/**
 * Words nobody wrote (plan 07 §4.4, S7): one supplied clip's sound, transcribed. A
 * kind of its own rather than `stt` with optional text, because `SttIn.text` is
 * required — it aligns known words — and widening it would move every narrated
 * film's stt input hash.
 */
export const TranscribeIn = z.strictObject({
  /** The ingested clip, untouched; the decoder reads its sound. */
  clipPath: z.string().min(1),
  durationMs: z.number().int().positive(),
});

/** In SOURCE time: what `cut_words` cuts on. */
export const TranscribeOut = z.strictObject({ words: z.array(Word) });

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    transcribe: { in: z.infer<typeof TranscribeIn>; out: z.infer<typeof TranscribeOut> };
  }
}
