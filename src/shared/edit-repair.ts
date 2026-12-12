import { MOTION } from "@core/edits.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * Repair before refuse (plan 07 §4.5): the slips a person reads past, fixed by code
 * and named, before `checkOp` judges. A model told "no shot 2" when it meant the id
 * whose digits are 2 spends a round on transcription; the same model told "shot 2
 * read as shot-0002" has lost nothing.
 *
 * Three repairs and no more, each one exact: an id by its digits, seconds within
 * `HAIR` of the narration floor, an enum spelled with other case or separators.
 * Anything further is still refused — a repair that guesses is a wrong edit, and a
 * wrong edit is worse than a refusal the model can read.
 */
const HAIR_S = 0.5;
const OPS = ["retime", "cut", "caption", "motion", "level"];
const PRESETS = Object.keys(MOTION);

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z]/gu, "");
const nearMiss = (said: unknown, names: ReadonlyArray<string>): string | undefined =>
  typeof said === "string" && !names.includes(said)
    ? names.find((n) => squash(n) === squash(said)) : undefined;

export function repairEdit(
  tool: string,
  args: Record<string, unknown>,
  facts: ReadonlyArray<ShotFacts>,
): { args: Record<string, unknown>; repairs: string[] } {
  const ops = args["ops"];
  if (tool !== "propose_edit" || !Array.isArray(ops)) return { args, repairs: [] };
  const repairs: string[] = [];
  const ids = new Set(facts.map((f) => f.id));

  const fixed = ops.map((raw: unknown) => {
    if (typeof raw !== "object" || raw === null) return raw;
    const op = { ...(raw as Record<string, unknown>) };

    const name = nearMiss(op["op"], OPS);
    if (name !== undefined) { repairs.push(`op "${String(op["op"])}" read as ${name}`); op["op"] = name; }

    const shot = op["shot"];
    const digits = typeof shot === "number" ? String(shot)
      : typeof shot === "string" && !ids.has(shot) ? /^(?:shot[-_ ]?)(\d+)$/iu.exec(shot)?.[1] : undefined;
    const id = digits === undefined ? undefined : `shot-${digits.padStart(4, "0")}`;
    if (id !== undefined && ids.has(id)) {
      repairs.push(`shot ${typeof shot === "number" ? shot : `"${String(shot)}"`} read as ${id}`);
      op["shot"] = id;
    }

    const preset = nearMiss(op["preset"], PRESETS);
    if (preset !== undefined) { repairs.push(`preset "${String(op["preset"])}" read as ${preset}`); op["preset"] = preset; }

    const floor = (facts.find((f) => f.id === op["shot"])?.durationMs ?? 0) / 1000;
    const s = op["seconds"];
    if (op["op"] === "retime" && typeof s === "number" && s < floor && floor - s <= HAIR_S) {
      repairs.push(`${String(op["shot"])} ${s}s is under its ${floor}s floor: raised to ${floor}s`);
      op["seconds"] = floor;
    }
    return op;
  });

  return repairs.length === 0 ? { args, repairs } : { args: { ...args, ops: fixed }, repairs };
}

/**
 * A question that names exactly one shot has already decided (S1's largest loss:
 * `asked-when-clear`, 17 over five runs — "Should we extend shot-0013…?" for "the
 * last shot is too short"). The loop sends it back once with this reason. A question
 * between two shots, or about none, is a real question and stands.
 */
export function askNamesOne(question: string, facts: ReadonlyArray<ShotFacts>): string | undefined {
  const named = [...new Set(question.match(/shot-\d{4}/gu) ?? [])].filter((id) => facts.some((f) => f.id === id));
  return named.length === 1
    ? `Your question already names ${named[0]}, so you know which shot is meant: stage the change on it. ` +
      "Ask only when you are choosing between shots."
    : undefined;
}
