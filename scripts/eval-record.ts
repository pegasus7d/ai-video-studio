import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The last number measured for a pack, and whether it still describes it.
 *
 * Tonight the shot-designer's instruction changed because a film about a Roman
 * aqueduct came out full of hard hats. `meta.version` was bumped, so the artifacts
 * are correctly stale — and nothing anywhere said "you changed what this agent is
 * told; the last measurement is about the old wording."
 *
 * A pack hash that reaches `artifactId` with no number beside it is the shape of
 * change that looks finished and is not.
 */
export interface EvalResult {
  /** The pack this number is about. Different hash, different pack, stale number. */
  readonly packHash: string;
  readonly score: string;
  /** ISO date. A number nobody has re-read in months should be visible as such. */
  readonly ran: string;
  readonly note?: string;
  // The numbers, with their noise (plan 07 E2). Optional: a stage pack measured over
  // the manifest has one exact count and no spread.
  readonly passed?: number;
  readonly total?: number;
  readonly runs?: number;
  readonly min?: number;
  readonly median?: number;
  readonly max?: number;
  readonly model?: string;
  readonly wallMs?: number;
  /** What this number does NOT establish. */
  readonly remaining?: ReadonlyArray<string>;
}

/** Why a case failed, counted by code into a closed list (E9.3). `stream`: the `stream` corpus's one kind. */
export type FailureKind = "refused" | "wrong-target" | "asked-when-clear" | "shotgun" | "empty" | "collateral" | "stream";

/** One run of one corpus. */
export interface EvalScore {
  readonly passed: number;
  readonly total: number;
  readonly failures: ReadonlyArray<{ case: string; kind: FailureKind; detail?: string }>;
}

export interface Spread { readonly runs: number; readonly min: number; readonly median: number; readonly max: number }

export function summarise(scores: ReadonlyArray<number>): Spread {
  const s = [...scores].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const median = s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  return { runs: s.length, min: s[0]!, median, max: s.at(-1)! };
}

/** E3: better only outside the spread. The repo measured 70, 80 and 85 % as one number. */
export function verdict(before: Spread, after: Spread): "better" | "worse" | "no change" {
  if (after.min > before.max) return "better";
  if (after.max < before.min) return "worse";
  return "no change";
}

/** A corpus's accepted record (`evals/<id>/baseline.json`). */
export interface Baseline extends Spread {
  /** Hash of the corpus files: an edited corpus makes this baseline stale. */
  readonly corpusHash: string;
  readonly model?: string;
  readonly ran?: string;
  /** Set when a regression was accepted anyway, and why. */
  readonly forced?: string;
}

/** E5: the baseline only ratchets. A lower min needs a reason, which is kept. */
export function accept(old: Baseline | undefined, next: Baseline, force?: string): Baseline {
  if (old !== undefined && next.min < old.min && force === undefined) {
    throw new Error(
      `refused: min ${next.min} is below the baseline's min ${old.min}. ` +
      '`--force "<reason>"` accepts it and records the reason.',
    );
  }
  return force === undefined ? next : { ...next, forced: force };
}

/** E9.1: the oracle failing is a bug in the corpus or a tool, never a fact about a model. */
export function fault(caller: "model" | "oracle", score: EvalScore): "corpus" | "model" | undefined {
  if (score.passed === score.total) return undefined;
  return caller === "oracle" ? "corpus" : "model";
}

const spreadText = (s: Spread | undefined): string => s === undefined ? "—" : `${s.min}/${s.median}/${s.max}`;

/** E8: the experiments row, ready to paste. */
export function row(r: {
  date: string; corpus: string; model: string; change: string;
  before?: Spread; after: Spread; remaining: ReadonlyArray<string>;
}): string {
  const v = r.before === undefined ? "first baseline" : verdict(r.before, r.after);
  return `| ${r.date} | ${r.corpus} | ${r.model} | ${r.change} | ${spreadText(r.before)} | ` +
    `${spreadText(r.after)} | ${v} | ${r.remaining.join("; ")} |`;
}

const baselineFile = (id: string): string => join("evals", id, "baseline.json");

export function readBaseline(id: string): Baseline | undefined {
  const path = baselineFile(id);
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Baseline : undefined;
}

export function writeBaseline(id: string, b: Baseline): void {
  writeFileSync(baselineFile(id), `${JSON.stringify(b, null, 2)}\n`);
}

export function corpusHash(files: ReadonlyArray<string>): string {
  const h = new Bun.CryptoHasher("sha256");
  for (const f of files) h.update(readFileSync(f));
  return h.digest("hex");
}

const file = (root: string, id: string): string => join(root, id, "eval", "latest.json");

export function writeResult(root: string, id: string, result: EvalResult): void {
  const path = file(root, id);
  mkdirSync(join(root, id, "eval"), { recursive: true });
  // Indented and newline-terminated: a person reviews this in a diff.
  writeFileSync(path, `${JSON.stringify(result, null, 2)}\n`);
}

export function readResult(root: string, id: string): EvalResult | undefined {
  const path = file(root, id);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as EvalResult;
  } catch {
    return undefined;
  }
}

/**
 * Why this pack's number no longer describes it, or nothing if it does.
 *
 * "Never measured" and "measured, then changed" get different messages: one message
 * for both would send someone looking for a file that is not there.
 */
export function staleness(
  root: string, id: string, packHash: string, opts: { expected?: boolean; model?: string } = {},
): string | undefined {
  if (opts.expected === false) return undefined;

  const last = readResult(root, id);
  if (last === undefined) {
    return `agents/${id} has never been measured — run \`bun run eval ${id}\``;
  }
  if (last.packHash !== packHash) {
    return (
      `agents/${id}'s instruction changed since it was last measured ` +
      `(${last.score}, ${last.ran}) — run \`bun run eval ${id}\``
    );
  }
  if (opts.model !== undefined && last.model !== undefined && last.model !== opts.model) {
    return `agents/${id} was measured on ${last.model} (${last.score}, ${last.ran}) and now runs on ${opts.model} — run \`bun run eval ${id}\``;
  }
  return undefined;
}
