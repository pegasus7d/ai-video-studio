import { splitSentences } from "@shared/sentences.ts";

/**
 * Sentences become beats, and a beat is one image.
 *
 * Where a sentence ENDS now lives in `shared/sentences.ts`, because a second
 * caller appeared — `fit-length.ts` trims a script to its word budget — and
 * `shared/` may import core only. What a BEAT is stays here: that is a pipeline
 * concept, and it is what this stage owns.
 */
export interface Beat {
  readonly id: string;
  readonly index: number;
  readonly text: string;
}

export interface SplitOptions {
  /**
   * How many beats to end up with. A beat is one image, so this is how many
   * images the video has — "a ten second reel with three images" says three.
   *
   * Sentences are MERGED to reach it, never dropped: cutting at the third
   * sentence would throw away the rest of the narration and end the video
   * mid-story with no error anywhere. Asking for more beats than there are
   * sentences gives what there is, because splitting a sentence to hit a number
   * would put an image change mid-phrase — the thing the splitter guards.
   */
  readonly beats?: number;
}

export function splitIntoBeats(input: string, opts: SplitOptions = {}): Beat[] {
  return regroup(splitSentences(input), opts.beats ?? 0).map((text, index) => ({
    // Zero-padded so unit ids sort lexicographically the way they run.
    id: `beat-${String(index).padStart(4, "0")}`,
    index,
    text,
  }));
}

/**
 * Merge sentences into `target` groups, as evenly as the counts allow.
 *
 * Even matters: left to a simple chunk size, six sentences into three groups
 * can come out 3-2-1, and the last image would be on screen for a sixth of the
 * time the first one is. Spreading the remainder over the earliest groups keeps
 * the pacing close to uniform, and pacing is ranked above image quality in
 * `00-overview.md`.
 */
function regroup(sentences: ReadonlyArray<string>, target: number): string[] {
  if (target <= 0 || target >= sentences.length) return [...sentences];

  const base = Math.floor(sentences.length / target);
  const extra = sentences.length % target;
  const out: string[] = [];
  let at = 0;
  for (let i = 0; i < target; i++) {
    const take = base + (i < extra ? 1 : 0);
    out.push(sentences.slice(at, at + take).join(" "));
    at += take;
  }
  return out;
}
