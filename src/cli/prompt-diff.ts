import type { LlmCall } from "@core/db/schema.ts";

/**
 * Was the instruction the same in these two runs?
 *
 * The most useful debugging view this product can have, and nearly free now that a
 * prompt is data with a hash. Three wordings of one instruction scored 30%, 15%
 * and 85% against an unchanged corpus, so when two runs differ in quality this is
 * the first question — and until the hashes existed, nobody could answer it
 * without reading paragraphs side by side and believing their own eyes.
 *
 * Keyed on stage and purpose, because that is the step: `script/outline:1` is a
 * different instruction from `script/section` even within one provider.
 */
type Call = Pick<LlmCall, "stage" | "purpose" | "system" | "instructionHash">;

const key = (c: Call): string => `${c.stage}/${c.purpose}`;

/** Only the lines that changed, with one line of context either side. */
function lineDiff(before: string, after: string): string[] {
  const a = before.split("\n");
  const b = after.split("\n");
  const out: string[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i];
    const right = b[i];
    if (left === right) continue;
    if (left !== undefined) out.push(`      - ${left}`);
    if (right !== undefined) out.push(`      + ${right}`);
  }
  return out;
}

export function diffInstructions(
  runA: string, runB: string,
  callsA: ReadonlyArray<Call>, callsB: ReadonlyArray<Call>,
): string {
  if (callsA.length === 0 && callsB.length === 0) {
    return `no LLM calls recorded in either ${runA} or ${runB}\n`;
  }

  // First of each step: a retry sends the same instruction with different data.
  const firstOf = (calls: ReadonlyArray<Call>): Map<string, Call> => {
    const m = new Map<string, Call>();
    for (const c of calls) if (!m.has(key(c))) m.set(key(c), c);
    return m;
  };
  const a = firstOf(callsA);
  const b = firstOf(callsB);

  const out: string[] = [`${runA} vs ${runB}`, ""];
  for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const left = a.get(k);
    const right = b.get(k);
    if (left === undefined) { out.push(`  ${k}: only in ${runB}`); continue; }
    if (right === undefined) { out.push(`  ${k}: only in ${runA}`); continue; }
    // Two nulls compare equal, and on its first real use this printed six steps
    // "identical" for two runs that predate the hash columns entirely. Saying
    // "the same" when the honest answer is "nobody wrote it down" is the one
    // failure a comparison tool must not have.
    if (left.instructionHash === null || right.instructionHash === null) {
      out.push(`  ${k}: not recorded — one of these runs predates instruction hashes`);
      continue;
    }
    if (left.instructionHash === right.instructionHash) {
      out.push(`  ${k}: instructions identical`);
      continue;
    }
    out.push(`  ${k}: instruction differs`);
    out.push(...lineDiff(left.system ?? "", right.system ?? ""));
  }
  return `${out.join("\n")}\n`;
}
