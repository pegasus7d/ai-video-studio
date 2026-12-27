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
/** A pause longer than this is cut to `BREATH_MS` (owner, 2026-12-27); the two sides fade into each other. */
const PAUSE_MS = 600;
const BREATH_MS = 250;
export const PAUSE_FADE_MS = 120;
/** How far a word's own edge may be from where it is heard: Whisper was 0.4 s early on "Pim," and 0.12 s short on "this." */
const LOOSE_MS = 400;

// \p{M}: a Hindi vowel sign is part of its word ("हिला" is not "हल").
const norm = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, "");

export type Ranges = { ok: true; ranges: Range[] } | { ok: false; code: "inside-word" | "no-such-words"; message: string };

type Quiet = ReadonlyArray<{ readonly startMs: number; readonly endMs: number }>;

/** Where the words are heard: each without the quiet a loose edge took in, and out to where its sound stops. */
export function voicedSpans(words: ReadonlyArray<Word>, quiet: Quiet = []): Range[] {
  const spans = words.flatMap((w): Range[] => {
    const heard = keptPieces(w.startMs, w.endMs, quiet.map((q) => [q.startMs, q.endMs]), 40);
    return heard.length > 0 ? heard : [[w.startMs, w.endMs]]; // whispered under the measure: still said
  });
  const inQuiet = (t: number): boolean => quiet.some((q) => t > q.startMs && t < q.endMs);
  return spans.map(([from, to], i) => {
    const starts = quiet.findLast((q) => q.endMs <= from)?.endMs, ends = quiet.find((q) => q.startMs >= to)?.startMs;
    return [
      starts !== undefined && !inQuiet(from) && from - starts <= LOOSE_MS && starts >= (spans[i - 1]?.[1] ?? 0) ? starts : from,
      ends !== undefined && !inQuiet(to) && ends - to <= LOOSE_MS && ends <= (spans[i + 1]?.[0] ?? Infinity) ? ends : to,
    ];
  });
}

/** `quiet`: where the clip was measured to be. Without it the word times are all there is. */
export function removalRanges(words: ReadonlyArray<Word>, remove: Remove, quiet?: Quiet): Ranges {
  if (remove === "fillers") {
    return { ok: true, ranges: words.filter((w) => FILLERS.has(norm(w.word))).map((w) => [w.startMs, w.endMs]) };
  }
  if (remove === "silences") {
    const side = (BREATH_MS + PAUSE_FADE_MS) / 2;
    const spans = voicedSpans(words, quiet);
    return { ok: true, ranges: spans.flatMap(([, to], i): Range[] => {
      const next = spans[i + 1]?.[0];
      return next !== undefined && next - to > PAUSE_MS ? [[to + side, next - side]] : [];
    }) };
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
