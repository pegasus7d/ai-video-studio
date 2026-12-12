import { splitSentences } from "@shared/sentences.ts";
import { THRESHOLDS } from "@shared/film-check/rules.ts";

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
  const grouped = regroup(splitSentences(input), opts.beats ?? 0);
  return grouped.flatMap((text, i) => fitShot(text, beatWordLimit(i === grouped.length - 1))).map((text, index) => ({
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

/**
 * How fast kokoro speaks, measured: 23 words in 9.5 s, 33 in 14.5 s, 24 in 10.6 s
 * (run_mxk99ypo, run_mxkait9n). A beat is one image, so its words are its seconds.
 */
export const SPOKEN_WORDS_PER_SECOND = 2.3;
/** The last shot also holds compose's 2 s tail. */
const TAIL_MS = 2000;

/** The most words one image may carry before the film check calls the shot overlong. */
export function beatWordLimit(last: boolean): number {
  const ms = THRESHOLDS.shots.maxShotMs - (last ? TAIL_MS : 0);
  return Math.floor((ms / 1000) * SPOKEN_WORDS_PER_SECOND) - 1; // -1: the lead-in and the breath
}

/**
 * A beat too long for one image becomes two, at the clause nearest its middle.
 *
 * One image a sentence held a 33-word sentence on screen 14.5 s (run_mxk99ypo shipped a
 * P0 shot_overlong). The image count a person asked for is honoured by `regroup`; this
 * only ever adds an image where the alternative is a shot the check fails. With no
 * comma, semicolon or dash, before a joining word (quality plan 2, D: the middle word
 * said "...when rocks melt due" | "to heat"); only with none of those, the middle word.
 * A word that opens a clause beats and/or/from, which as often join two nouns
 * ("heat and pressure") as two clauses.
 */
const CLAUSE_WORD = /^(?:when|because|as|which|that|while)$/iu;
const LINK_WORD = /^(?:and|but|or|so|from|with)$/iu;
function fitShot(text: string, limit: number): string[] {
  const words = text.split(/\s+/u).filter((w) => w !== "");
  if (words.length <= limit || words.length < 8) return [text];
  const mid = words.length / 2;
  // Cut AFTER word i; a clause end is a word ending in , ; : or a dash on its own.
  const clauses = words.map((_, i) => i).filter((i) => i >= 3 && i < words.length - 4 && /[,;:]$|^[—–-]$/u.test(words[i]!));
  const nearest = (cuts: number[]) => cuts.reduce((a, b) => (Math.abs(b + 1 - mid) < Math.abs(a + 1 - mid) ? b : a));
  // No punctuation: cut BEFORE a joining word (after word i - 1), never mid-phrase.
  const before = (re: RegExp) => words.map((_, i) => i - 1).filter((i) => i >= 3 && i < words.length - 4 && re.test(words[i + 1]!));
  const joins = [before(CLAUSE_WORD), before(LINK_WORD)].find((c) => c.length > 0);
  const at = clauses.length > 0 ? nearest(clauses) : joins !== undefined ? nearest(joins) : Math.floor(mid) - 1;
  return [...fitShot(words.slice(0, at + 1).join(" "), limit), ...fitShot(words.slice(at + 1).join(" "), limit)];
}
