/**
 * Phase 0's naive sentence split. Deliberately not an NLP model — `06-build-order.md`
 * calls for "naive", and an LLM `beats` provider arrives in Phase 2.
 *
 * It does guard abbreviations, because a split inside "Dr. Mallory" lands an image change
 * mid-phrase, and pacing — image changes falling on narration beats — is ranked third for
 * perceived quality in `00-overview.md`, above the images themselves.
 */

export interface Beat {
  readonly id: string;
  readonly index: number;
  readonly text: string;
}

const TERMINATORS = ".!?";
const CLOSERS = "\"'”’)]";

/** Lowercased, without the dot. A dot straight after one of these does not end a sentence. */
const ABBREVIATIONS = new Set([
  "dr", "mr", "mrs", "ms", "prof", "sr", "jr", "st", "mt",
  "etc", "vs", "no", "fig", "approx", "ca", "cf", "al",
]);

export interface SplitOptions {
  /**
   * How many beats to end up with. A beat is one image, so this is how many
   * images the video has — "a ten second reel with three images" says three.
   *
   * Sentences are MERGED to reach it, never dropped: cutting at the third
   * sentence would throw away the rest of the narration and end the video
   * mid-story with no error anywhere. Asking for more beats than there are
   * sentences gives what there is, because splitting a sentence to hit a number
   * would put an image change mid-phrase — the thing this file already guards
   * against with its abbreviation list.
   */
  readonly beats?: number;
}

export function splitIntoBeats(input: string, opts: SplitOptions = {}): Beat[] {
  const text = input.replace(/\s+/gu, " ").trim();
  if (text === "") return [];

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === undefined || !TERMINATORS.includes(ch)) continue;

    // Consume a run, so "..." and "?!" break once rather than once per mark.
    let end = i;
    for (;;) {
      const nxt = text[end + 1];
      if (nxt === undefined || !TERMINATORS.includes(nxt)) break;
      end++;
    }

    // A closing quote or bracket belongs to the sentence it closes.
    let close = end;
    for (;;) {
      const nxt = text[close + 1];
      if (nxt === undefined || !CLOSERS.includes(nxt)) break;
      close++;
    }

    // A terminator mid-token is not a terminator: "3.5", "example.com".
    const following = text[close + 1];
    if (following !== undefined && following !== " ") {
      i = end;
      continue;
    }

    if (ch === "." && end === i && isAbbreviation(text, start, i)) continue;

    const sentence = text.slice(start, close + 1).trim();
    if (sentence !== "") sentences.push(sentence);
    start = close + 1;
    i = close;
  }

  const tail = text.slice(start).trim();
  if (tail !== "") sentences.push(tail);

  return regroup(sentences, opts.beats ?? 0).map((sentenceText, index) => ({
    // Zero-padded so unit ids sort lexicographically the way they run.
    id: `beat-${String(index).padStart(4, "0")}`,
    index,
    text: sentenceText,
  }));
}

/**
 * Merge sentences into `target` groups, as evenly as the counts allow.
 *
 * Even matters: left to a simple chunk size, six sentences into three groups can
 * come out 3-2-1, and the last image would be on screen for a sixth of the time
 * the first one is. Spreading the remainder over the earliest groups keeps the
 * pacing close to uniform, and pacing is ranked above image quality in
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

function isAbbreviation(text: string, start: number, dotIndex: number): boolean {
  const word = /([A-Za-z]+)$/u.exec(text.slice(start, dotIndex));
  return word !== null && word[1] !== undefined && ABBREVIATIONS.has(word[1].toLowerCase());
}
