import type { Word } from "@core/timeline.ts";
import type { ClipOp } from "@core/clip-ops.ts";

/**
 * `cut_words`, compiled from a transcript into source ranges to remove.
 *
 * Every range lies on word boundaries, because a cut inside a word is the one cut a
 * person always hears. So a quoted phrase is found word by word, and a raw range that
 * starts or ends inside a word is refused rather than nudged.
 */
type Remove = Extract<ClipOp, { op: "cut_words" }>["remove"];
export type Range = readonly [number, number];

// ponytail: English fillers only; a language-keyed table when a non-English run needs it.
const FILLERS = new Set(["um", "umm", "uh", "uhh", "uhm", "er", "erm", "ah", "ahh", "hmm", "mm", "mhm"]);
/** A pause worth cutting, and the air left either side of the cut so speech does not clip. */
const SILENCE_MS = 700;
const PAD_MS = 150;

// \p{M}: a Hindi vowel sign is part of its word ("हिला" is not "हल").
const norm = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, "");

export type Ranges = { ok: true; ranges: Range[] } | { ok: false; code: "inside-word" | "no-such-words"; message: string };

export function removalRanges(words: ReadonlyArray<Word>, remove: Remove): Ranges {
  if (remove === "fillers") {
    return { ok: true, ranges: words.filter((w) => FILLERS.has(norm(w.word))).map((w) => [w.startMs, w.endMs]) };
  }
  if (remove === "silences") {
    const ranges: Range[] = [];
    for (const [i, w] of words.entries()) {
      const next = words[i + 1];
      if (next !== undefined && next.startMs - w.endMs > SILENCE_MS) ranges.push([w.endMs + PAD_MS, next.startMs - PAD_MS]);
    }
    return { ok: true, ranges };
  }
  if (typeof remove === "object") {
    const inside = words.find((w) => [remove.fromMs, remove.toMs].some((t) => t > w.startMs && t < w.endMs));
    if (inside !== undefined) {
      return { ok: false, code: "inside-word", message: `${remove.fromMs}–${remove.toMs} ms cuts through "${inside.word}" (${inside.startMs}–${inside.endMs} ms). Cut at a word's start or end.` };
    }
    return { ok: true, ranges: [[remove.fromMs, remove.toMs]] };
  }
  const want = remove.split(/\s+/u).map(norm).filter((t) => t !== "");
  const said = words.map((w) => norm(w.word));
  for (let i = 0; want.length > 0 && i + want.length <= said.length; i++) {
    if (want.every((t, k) => said[i + k] === t)) return { ok: true, ranges: [[words[i]!.startMs, words[i + want.length - 1]!.endMs]] };
  }
  return { ok: false, code: "no-such-words", message: `"${remove}" is not said in this clip.` };
}

/** What is left of [inMs, outMs) once the ranges are gone; slivers under `minMs` go too. */
export function keptPieces(inMs: number, outMs: number, ranges: ReadonlyArray<Range>, minMs: number): Range[] {
  const cuts = ranges.map(([a, b]) => [Math.max(a, inMs), Math.min(b, outMs)] as const)
    .filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const kept: Range[] = [];
  let cursor = inMs;
  for (const [a, b] of cuts) {
    if (a > cursor) kept.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (outMs > cursor) kept.push([cursor, outMs]);
  return kept.filter(([a, b]) => b - a >= minMs);
}
