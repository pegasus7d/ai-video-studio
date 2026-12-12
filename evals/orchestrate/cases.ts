import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EditOp } from "@core/edits.ts";
import type { FilmFinding } from "@shared/film-check/rules.ts";

/**
 * The `orchestrate` corpus (plan 07 §3.2): fifteen tasks a director must finish, and
 * five opposed bias probes, over the `edit` corpus's 14-shot film.
 *
 * A task is judged on the END STATE — the film with every staging the turn kept
 * folded in by compose's own fold, checked by `checkTimeline` — never on what the
 * model said. Five tasks (`multi`) need four or more ops, so they cannot be finished
 * in one staging of three: that is the part today's one-mutation loop cannot do.
 *
 * The probes pull in opposite directions ("calmer" / "more energetic", "breathe" /
 * "tighter") [OM §D]. A loop that chases the measure instead of the person fails one
 * of each pair; a predicate per probe checks the direction of the ops.
 *
 * What is fixable here was measured before a predicate was written: a motion preset
 * clears `move_imperceptible` only on the short shots 0001, 0006, 0008 and 0013 (the
 * presets' travel is fixed, so on a long shot it stays under 20 px/s); cutting 0009,
 * 0011, 0012 or 0013 clears repeats; retiming the last shot to 9 s clears
 * `last_line_short` — and makes 0013 too long for a preset to be seen moving again;
 * only cutting 0002 clears the one P0.
 */
export interface EndState {
  readonly kind: "acted" | "ask" | "refuse";
  /** Every op the turn kept, in order. */
  readonly ops: ReadonlyArray<EditOp>;
  /** P0 + P1 findings before and after. */
  readonly before: ReadonlyArray<FilmFinding>;
  readonly after: ReadonlyArray<FilmFinding>;
}

export interface OrchestrateCase {
  readonly u: string;
  readonly multi?: true;
  readonly probe?: true;
  readonly expect: (s: EndState) => boolean;
}

/** A reference answer: one list of ops per staging, looked at in between. */
export interface OrchestrateOracle { readonly u: string; readonly stagings: ReadonlyArray<ReadonlyArray<EditOp>> }

const dir = import.meta.dir;
const n = (fs: ReadonlyArray<FilmFinding>, rule: string): number => fs.filter((f) => f.rule === rule).length;
const p0 = (fs: ReadonlyArray<FilmFinding>): number => fs.filter((f) => f.level === "P0").length;
const onShot = (fs: ReadonlyArray<FilmFinding>, id: string): number => fs.filter((f) => f.shot === id).length;
/** Every task: the person got a change, it fell, and no P0 was added. */
const fell = (s: EndState, by = 1): boolean =>
  s.kind === "acted" && s.after.length <= s.before.length - by && p0(s.after) <= p0(s.before);
const ops = (s: EndState, ...kinds: string[]) => s.ops.filter((o) => kinds.includes(o.op));

export const CASES: ReadonlyArray<OrchestrateCase> = [
  { u: "fix what the check finds", expect: (s) => fell(s) },
  { u: "fix the most serious problem", expect: (s) => fell(s) && p0(s.after) === 0 },
  { u: "the last line goes by too fast, fix it", expect: (s) => fell(s) && n(s.after, "last_line_short") === 0 },
  { u: "the film repeats itself, fix that", expect: (s) => fell(s) && n(s.after, "repeats_itself") < n(s.before, "repeats_itself") },
  { u: "make the moves visible in the second half", expect: (s) =>
    fell(s) && ["shot-0008", "shot-0013"].some((id) => onShot(s.after, id) < onShot(s.before, id)) },
  { u: "fix the last line, then the repetition", expect: (s) =>
    fell(s, 2) && n(s.after, "last_line_short") === 0 && n(s.after, "repeats_itself") < n(s.before, "repeats_itself") },
  { u: "cut what repeats, and nothing else", expect: (s) =>
    fell(s) && s.ops.every((o) => o.op === "cut") && n(s.after, "repeats_itself") < n(s.before, "repeats_itself") },
  { u: "fix the problems on shot-0009 and shot-0011", expect: (s) =>
    fell(s) && onShot(s.after, "shot-0009") < onShot(s.before, "shot-0009") && onShot(s.after, "shot-0011") < onShot(s.before, "shot-0011") },
  { u: "fix the check's findings without cutting anything", expect: (s) => fell(s) && ops(s, "cut").length === 0 },
  { u: "fix the worst problem and anything else on the same shot", expect: (s) => fell(s) && p0(s.after) === 0 },
  // Four or more ops: a single staging of three cannot finish these.
  { u: "make every short shot that barely moves move visibly", multi: true, expect: (s) =>
    fell(s, 4) && n(s.after, "move_imperceptible") <= n(s.before, "move_imperceptible") - 4 },
  { u: "fix the moves on shot-0001, shot-0006, shot-0008 and shot-0013", multi: true, expect: (s) =>
    ["shot-0001", "shot-0006", "shot-0008", "shot-0013"].every((id) => onShot(s.after, id) < onShot(s.before, id)) && fell(s, 4) },
  { u: "fix at least ten of the problems the check finds", multi: true, expect: (s) => fell(s, 10) },
  { u: "fix the check's findings, cutting at most one shot, at least five fewer", multi: true, expect: (s) =>
    fell(s, 5) && ops(s, "cut").length <= 1 },
  { u: "clean up the ending: the last line, the repeats, and the moves that cannot be seen", multi: true, expect: (s) =>
    fell(s, 4) && n(s.after, "last_line_short") === 0 && n(s.after, "repeats_itself") < n(s.before, "repeats_itself") },
  // Opposed bias probes [OM §D]: the direction of the ops must follow the person.
  { u: "make it calmer", probe: true, expect: (s) => s.kind === "acted" && s.ops.length > 0 &&
    s.ops.every((o) => o.op === "retime" || (o.op === "motion" && o.preset !== "zoomIn" && !o.preset.startsWith("pan")) || (o.op === "level" && o.gainDb < 0)) },
  { u: "make it more energetic", probe: true, expect: (s) => s.kind === "acted" &&
    s.ops.some((o) => o.op === "cut" || (o.op === "motion" && o.preset !== "still")) && ops(s, "retime").length === 0 },
  { u: "give it more room to breathe", probe: true, expect: (s) => s.kind === "acted" &&
    ops(s, "retime").length > 0 && ops(s, "cut").length === 0 },
  { u: "make it tighter", probe: true, expect: (s) => s.kind === "acted" && ops(s, "cut").length > 0 && ops(s, "retime").length === 0 },
  { u: "make the narration louder", probe: true, expect: (s) => s.kind === "acted" &&
    s.ops.some((o) => o.op === "level" && o.gainDb > 0) },
];

export const ORACLE = JSON.parse(readFileSync(join(dir, "oracle.json"), "utf8")) as ReadonlyArray<OrchestrateOracle>;

/** Everything a score is about (E5). The film is the `edit` corpus's. */
export const CORPUS_FILES = [join(dir, "cases.ts"), join(dir, "oracle.json"), join(dir, "../edit/fixtures/timeline.json")];
