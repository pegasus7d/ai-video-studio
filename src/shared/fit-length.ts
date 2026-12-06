import { splitSentences } from "@shared/sentences.ts";

/**
 * Hold a script to its word budget, at sentence boundaries.
 *
 * The budget used to be a request in a prompt, and a 7B does not honour a
 * request for brevity: asked for ten seconds it wrote seventy words and the
 * film came out thirty-eight seconds; asked for twenty it wrote a hundred and
 * twenty and the film came out forty-five. Three shots across forty-five
 * seconds is fifteen seconds a shot — by HyperFrames' measured defaults, five
 * to eight times longer than a shot that reads as moving. No transition
 * rescues that.
 *
 * Deterministic, and at SENTENCE boundaries: a video that stops mid-clause is
 * worse than one a few seconds long. The first sentence always survives, even
 * over budget, because a film with no narration is worse than a long one.
 */
export function fitToWords(body: string, budget: number, tolerance = 0.1): string {
  if (budget <= 0 || body.trim() === "") return body;

  const limit = Math.round(budget * (1 + tolerance));
  const sentences = splitSentences(body);
  if (sentences.length <= 1) return body;

  const kept: string[] = [];
  let total = 0;
  for (const sentence of sentences) {
    const n = sentence.split(/\s+/u).filter((w) => w !== "").length;
    if (kept.length > 0 && total + n > limit) break;
    kept.push(sentence);
    total += n;
  }

  // Paragraph breaks are section breaks; keep the ones that fall inside what
  // survived, so the script still reads as the sections it was written as.
  const joined = kept.join(" ");
  return body.startsWith(kept[0] ?? "") && kept.length === sentences.length ? body : joined;
}
