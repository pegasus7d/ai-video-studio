import type { ShotFacts } from "@shared/edit-parse.ts";
import { line, THRESHOLDS, type FilmFinding } from "@shared/film-check/rules.ts";

/**
 * A film that says the same thing twice.
 *
 * Found by hand on a real 14-shot film: shots 3 and 10 were 88% the same, 5 and 12
 * were 96%, 6 and 13 were 71%, 7 and 14 were 83%. Half the second act repeated the
 * first. `check_film` reported EIGHTEEN findings on that film and not one was this,
 * because every rule it had measured time.
 *
 * It is the largest quality fault found in a film from this pipeline, and the one a
 * viewer notices first — nobody needs telling that a documentary just repeated
 * itself. It is also arithmetic, which is why it belongs here and not in a model.
 */

/** Shortest narration worth comparing. "and then" twice is not a repeat. */
const MIN_WORDS = 8;

/**
 * Ratio of the longest common subsequence to the longer text, over WORDS.
 *
 * Over words rather than characters so that "located" and "discovered" cost one
 * difference rather than nine, and a subsequence rather than a set so that word
 * order still counts — otherwise every shot about one subject would look like a
 * repeat of every other, and a rule that fires constantly is a rule people turn off.
 */
export function similarity(a: string, b: string): number {
  const x = a.toLowerCase().split(/\W+/u).filter((w) => w !== "");
  const y = b.toLowerCase().split(/\W+/u).filter((w) => w !== "");
  if (x.length === 0 || y.length === 0) return 0;

  // Classic LCS, which is O(n·m) — fine for narration, where n is tens of words.
  const table: number[][] = Array.from({ length: x.length + 1 }, () =>
    new Array<number>(y.length + 1).fill(0));
  for (let i = 1; i <= x.length; i += 1) {
    for (let j = 1; j <= y.length; j += 1) {
      table[i]![j] = x[i - 1] === y[j - 1]
        ? (table[i - 1]![j - 1] ?? 0) + 1
        : Math.max(table[i - 1]![j] ?? 0, table[i]![j - 1] ?? 0);
    }
  }
  return (table[x.length]![y.length] ?? 0) / Math.max(x.length, y.length);
}

export function repeats(shots: ReadonlyArray<ShotFacts>): FilmFinding[] {
  const said = shots.map((s) => s.cues.join(" "));
  const found: FilmFinding[] = [];

  for (let i = 0; i < shots.length; i += 1) {
    for (let j = i + 1; j < shots.length; j += 1) {
      const a = said[i] ?? "", b = said[j] ?? "";
      if (a.split(/\s+/u).length < MIN_WORDS || b.split(/\s+/u).length < MIN_WORDS) continue;

      const score = similarity(a, b);
      if (score < THRESHOLDS.narration.maxSimilarity) continue;

      const first = shots[i]!, second = shots[j]!;
      found.push({
        rule: "repeats_itself",
        level: "P1",
        atMs: second.startMs,
        shot: second.id,
        measured: { similarity: Math.round(score * 100) / 100 },
        floor: { maxSimilarity: THRESHOLDS.narration.maxSimilarity },
        message: line(
          second.startMs,
          second.id,
          `says what ${first.id} already said (${Math.round(score * 100)}% the same): ` +
            `"${b.slice(0, 48)}…"`,
          `cut ${second.id}, or rewrite the beat so it adds something`,
        ),
      });
    }
  }
  return found;
}
