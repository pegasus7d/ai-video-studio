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

export function splitIntoBeats(input: string): Beat[] {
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

  return sentences.map((sentenceText, index) => ({
    // Zero-padded so unit ids sort lexicographically the way they run.
    id: `beat-${String(index).padStart(4, "0")}`,
    index,
    text: sentenceText,
  }));
}

function isAbbreviation(text: string, start: number, dotIndex: number): boolean {
  const word = /([A-Za-z]+)$/u.exec(text.slice(start, dotIndex));
  return word !== null && word[1] !== undefined && ABBREVIATIONS.has(word[1].toLowerCase());
}
