import type { ShotOp } from "@core/edits.ts";
import { ranked, type FilmFinding, type FilmLevel } from "@shared/film-check/rules.ts";
import { fixFor, NO_MECHANICAL_FIX, type CanvasLike, type ShotLike } from "@shared/film-check/fixes.ts";

/**
 * Check, fix, render, check again — the loop HyperFrames has and this did not.
 *
 * Their films get good because that loop runs with a growing list of banned defaults;
 * ours rendered once and stopped. What makes it safe to automate is the progress
 * measure: a pass that does not lower the counts has achieved nothing, and a loop
 * that cannot tell is one that polishes forever.
 */
export interface Plan {
  readonly ops: ReadonlyArray<ShotOp>;
  /** Findings with no op that fixes them, with the reason. Reported, never dropped. */
  readonly cannot: ReadonlyArray<string>;
}

export interface Pass {
  readonly n: number;
  readonly counts: Record<FilmLevel, number>;
  readonly ops: ReadonlyArray<ShotOp>;
  readonly cannot: ReadonlyArray<string>;
}

/** The same cap every edit here obeys: two shots that matter beats every shot. */
const MAX_OPS = 3;

export function planPass(
  findings: ReadonlyArray<FilmFinding>,
  shots: ReadonlyArray<ShotLike>,
  canvas: CanvasLike,
): Plan {
  const ops: ShotOp[] = [];
  const cannot: string[] = [];
  // One op per shot: two findings on one shot produce two ops that fight, and the
  // fold applies the last, so the first silently did nothing.
  const touched = new Set<string>();

  for (const finding of ranked(findings)) {
    const reason = NO_MECHANICAL_FIX[finding.rule];
    if (reason !== undefined) {
      if (!cannot.includes(reason)) cannot.push(reason);
      continue;
    }
    if (ops.length >= MAX_OPS) continue;
    const op = fixFor(finding, shots, canvas);
    if (op === undefined || touched.has(op.shot)) continue;
    touched.add(op.shot);
    ops.push(op);
  }

  return { ops, cannot };
}

export interface Verdict {
  readonly improving: boolean;
  readonly why?: string;
  readonly text: string;
}

const faults = (p: Pass): number => p.counts.P0 * 100 + p.counts.P1 * 10 + p.counts.P2;

/**
 * Whether another pass is worth running.
 *
 * Weighted, so trading one P1 for three P2s still counts as progress and the reverse
 * does not — the alternative, counting findings, lets a loop "improve" a film by
 * turning one serious fault into several small ones.
 */
export function summarise(passes: ReadonlyArray<Pass>): Verdict {
  const last = passes.at(-1);
  const prev = passes.at(-2);
  const line = passes
    .map((p) => `pass ${p.n}: ${p.counts.P0} P0, ${p.counts.P1} P1, ${p.counts.P2} P2`)
    .join("\n");

  if (last === undefined) return { improving: false, why: "no passes ran", text: line };
  if (prev === undefined) return { improving: true, text: line };

  if (faults(last) > faults(prev)) {
    return { improving: false, why: "a fix made it worse; stopping", text: line };
  }
  if (faults(last) === faults(prev)) {
    return { improving: false, why: "the counts did not fall; stopping", text: line };
  }
  return { improving: true, text: line };
}
