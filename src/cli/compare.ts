import type { FilmFinding, FilmLevel } from "@shared/film-check/rules.ts";

/**
 * Did the change help?
 *
 * Asked by hand three times in one evening — once about the review loop, where the
 * honest answer turned out to be "no: the fold did all of it, and the review's three
 * ops changed nothing". That answer was only available because a control was run, and
 * a question asked that often with an answer that surprising belongs in a command.
 */
export interface Film {
  readonly runId: string;
  readonly findings: ReadonlyArray<FilmFinding>;
}

export interface Comparison {
  readonly better: boolean;
  readonly text: string;
}

/**
 * Weighted, like the review loop's. Counting findings would call it a regression to
 * trade one serious fault for two small ones, which is backwards — and would let a
 * loop "improve" a film by splitting one problem into several.
 */
const WEIGHT: Record<FilmLevel, number> = { P0: 100, P1: 10, P2: 1, info: 0 };
const score = (f: Film): number =>
  f.findings.reduce((n, x) => n + (WEIGHT[x.level] ?? 0), 0);

export function compareFilms(before: Film, after: Film): Comparison {
  const rules = [...new Set([...before.findings, ...after.findings].map((f) => f.rule))].sort();
  const count = (f: Film, rule: string): number =>
    f.findings.filter((x) => x.rule === rule).length;

  const width = Math.max(8, ...rules.map((r) => r.length));
  const rows = rules.map((rule) => {
    const a = count(before, rule), b = count(after, rule);
    // An arrow for every rule, changed or not: a report that hides what stayed the
    // same reads as "everything else was fixed".
    const mark = b < a ? "fixed" : b > a ? "WORSE" : "";
    return `  ${rule.padEnd(width)}  ${String(a).padStart(2)} → ${String(b).padStart(2)}  ${mark}`;
  });

  const sa = score(before), sb = score(after);
  const verdict = sb < sa
    ? `better: ${sa} → ${sb}`
    : sb > sa ? `WORSE: ${sa} → ${sb}` : `no change: ${sa} → ${sb}`;

  return {
    better: sb < sa,
    text: [
      `${before.runId} → ${after.runId}`,
      "",
      ...(rows.length === 0 ? ["  nothing wrong with either"] : rows),
      "",
      `  ${verdict}`,
      "",
    ].join("\n"),
  };
}
