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
  root: string, id: string, packHash: string, opts: { expected?: boolean } = {},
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
  return undefined;
}
