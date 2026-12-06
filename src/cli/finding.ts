// Shared by every doctor check. Lives apart from doctor.ts so a check module and
// the aggregator do not import each other.
/**
 * Three levels, not two. An interrupted fetch leaves orphaned `.incomplete` blobs beside
 * a model that loads perfectly well — Kokoro is in exactly that state — so treating
 * partials as a hard failure is as misleading as ignoring them.
 */
export type Level = "ok" | "warn" | "fail";

export interface Finding {
  readonly name: string;
  readonly level: Level;
  readonly detail: string;
  /** What the user should run. Absent when nothing needs doing. */
  readonly fix?: string;
}
