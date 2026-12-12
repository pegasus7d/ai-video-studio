import { splitSentences } from "@shared/sentences.ts";

/**
 * An image prompt with every sentence about the narrator taken out.
 *
 * A character film draws its narrator separately, over the picture. qwen still wrote
 * "The narrator points at the ruler" into imagePrompt (run_mxkait9n), and FLUX drew
 * a hand and fingers into the shot behind the narrator. The prompt tells it not to;
 * this makes sure. A sentence, not a word: "a ruler beside the narrator's hand" with
 * the word removed still asks for a hand.
 */
// ponytail: matches "narrator" only; "presenter"/"host" if a run shows the model drifting to them.
const ABOUT_NARRATOR = /\bnarrator/iu;

export function withoutNarrator(prompt: string): string {
  if (!ABOUT_NARRATOR.test(prompt)) return prompt;
  return splitSentences(prompt).filter((s) => !ABOUT_NARRATOR.test(s)).join(" ").trim();
}
