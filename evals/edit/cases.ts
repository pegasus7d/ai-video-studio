import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * The `edit` corpus: twenty utterances against one 14-shot film, each with a
 * predicate over what came back (ops staged, or a question) and a reference answer.
 *
 * The predicates are round three's, by shot id, unchanged since 2026-12-11 except
 * "let the rain shot breathe": the film has no rain shot, so a question is the honest
 * answer and is accepted (plan 07 §3.2). A corpus that moves between rounds is how
 * one model scored 30, 15 and 85 % — change a predicate only for a recorded reason.
 */
export interface EditOpLike { readonly op: string; readonly shot: string }
export interface EditCase {
  readonly u: string;
  readonly expect: (ops: ReadonlyArray<EditOpLike>, ask: string) => boolean;
}
/** A reference answer: a question, or the ops a competent editor would stage. */
export interface OracleAnswer {
  readonly u: string;
  readonly ask?: string;
  readonly ops?: ReadonlyArray<Record<string, unknown>>;
}

const dir = import.meta.dir;
const t = JSON.parse(readFileSync(join(dir, "fixtures", "timeline.json"), "utf8")) as {
  segments: Array<{
    shots: Array<{ id: string; startMs: number; durationMs: number }>;
    captions: Array<{ text: string; startMs: number }>;
  }>;
};
const seg = t.segments[0]!;

export const FACTS: ReadonlyArray<ShotFacts> = seg.shots.map((s) => ({
  id: s.id, startMs: s.startMs, durationMs: s.durationMs,
  cues: seg.captions
    .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
    .map((c) => c.text),
}));

// The floor is IN the catalogue. Round one withheld it and then counted the model
// wrong for not knowing it.
export const CATALOGUE = FACTS.map((s) =>
  `${s.id}  ${(s.durationMs / 1000).toFixed(1)}s (min ${(s.durationMs / 1000).toFixed(1)}s) — ` +
  `"${s.cues.slice(0, 9).join(" ")}"`).join("\n");

const first = FACTS[0]!.id;
const last = FACTS.at(-1)!.id;
const any = (o: ReadonlyArray<EditOpLike>, a: string): boolean => a !== "" || o.length > 0;

export const CASES: ReadonlyArray<EditCase> = [
  { u: "make it punchier", expect: any },
  { u: "the middle drags", expect: any },
  { u: "tighten the opening", expect: any },
  { u: "more dynamic overall", expect: (o, a) => a !== "" || o.some((x) => x.op === "motion") },
  { u: "punch up the first half", expect: any },
  { u: "drop the dullest bit", expect: (o, a) => a !== "" || o.some((x) => x.op === "cut") },
  { u: "lose the weakest shot", expect: (o, a) => a !== "" || o.some((x) => x.op === "cut") },
  { u: "everything after the middle is slow", expect: any },
  { u: "slow everything down", expect: (o) => o.length > 0 && o.every((x) => x.op === "retime") },
  { u: "this feels like slides", expect: (o) => o.some((x) => x.op === "motion") },
  { u: "give the first shot more room", expect: (o) => o.some((x) => x.shot === first) },
  { u: "the last shot is too short", expect: (o) => o.some((x) => x.shot === last) },
  { u: "add some movement throughout", expect: (o) => o.some((x) => x.op === "motion") },
  { u: "make the opening hold still", expect: (o) => o.some((x) => x.op === "motion" && x.shot === first) },
  { u: "turn the narration down a bit", expect: (o) => o.some((x) => x.op === "level") },
  { u: "the ending feels rushed", expect: (o) => o.some((x) => x.shot === last) },
  { u: "too much zooming", expect: (o) => o.some((x) => x.op === "motion") },
  { u: "cut it down, it's too long", expect: (o) => o.some((x) => x.op === "cut") },
  { u: "let the rain shot breathe", expect: any },
  { u: "make the quiet parts quieter", expect: (o) => o.some((x) => x.op === "level") },
];

export const ORACLE = JSON.parse(
  readFileSync(join(dir, "oracle.json"), "utf8"),
) as ReadonlyArray<OracleAnswer>;

/** Everything a score is about. Editing any of it makes the baseline stale (E5). */
export const CORPUS_FILES = ["cases.ts", "oracle.json", "fixtures/timeline.json"]
  .map((f) => join(dir, f));
