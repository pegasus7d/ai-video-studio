/**
 * `bun run eval judge`: the picture judge on labelled stills (ADR 0036). A case passes
 * when the judge finds the problems the label names and no others; the lines under it say
 * how it did at the one question a retry hangs on — is this still bad? — and at each part.
 */
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hashJson } from "@core/hash.ts";
import provider from "@providers/judge/ollama-qwen3-vl.ts";
import { Problem, sayProblems, type PictureVerdict } from "@shared/picture-check.ts";
import type { EvalScore } from "@scripts/eval-record.ts";

interface JudgeCase {
  id: string; picture: string; topic: string; prompt: string; noPeople: boolean; reference?: string; previous?: string;
  label: { people: boolean; problems: Problem[] }; note?: string;
}

/** Of what was flagged, how much was right; of what was wrong, how much was flagged. */
export function precisionRecall(pairs: ReadonlyArray<readonly [said: boolean, is: boolean]>): string {
  const n = (f: (p: readonly [boolean, boolean]) => boolean) => pairs.filter(f).length;
  const [tp, fp, fn] = [n(([s, i]) => s && i), n(([s, i]) => s && !i), n(([s, i]) => !s && i)];
  const share = (a: number, b: number) => (b === 0 ? "–" : `${Math.round((100 * a) / b)} % (${a}/${b})`);
  return `precision ${share(tp, tp + fp)} · recall ${share(tp, tp + fn)}`;
}

export async function runJudge(o: { caller: "model" | "oracle"; model?: string; log: (line: string) => void }): Promise<EvalScore> {
  const cases = JSON.parse(readFileSync("evals/judge/cases.json", "utf8")) as JudgeCase[];
  const picture = (name: string) => join("evals/judge/pictures", name);
  const said = new Map<string, Pick<PictureVerdict, "people" | "problems"> & { why: string }>();
  let ms = 0;
  if (o.caller === "oracle") for (const c of cases) said.set(c.id, { ...c.label, why: "" });
  else {
    const units = cases.map((c) => {
      const input = { path: picture(c.picture), at: "still" as const, topic: c.topic, prompt: c.prompt, noPeople: c.noPeople,
        ...(c.reference === undefined ? {} : { reference: picture(c.reference) }), ...(c.previous === undefined ? {} : { previous: picture(c.previous) }) };
      return { unitId: c.id, input, inputHash: hashJson(input), seed: 0 };
    });
    const ctx = { workDir: mkdtempSync(join(tmpdir(), "avs-eval-judge-")), signal: new AbortController().signal, report: () => {}, recordLlm: () => {} };
    const started = Date.now();
    for await (const r of provider.run(units, provider.params.parse(o.model === undefined ? {} : { model: o.model }), ctx as never)) {
      if (r.ok) said.set(r.unitId, { ...r.out, why: `${sayProblems(r.out)} [seen: ${r.out.seen} | asked: ${r.out.asked}]` });
      else o.log(`  ${r.unitId}: ${r.error}`);
    }
    ms = Date.now() - started;
    await provider.unload?.();
  }

  const failures: Array<EvalScore["failures"][number]> = [];
  const answered = cases.filter((c) => said.has(c.id));
  for (const c of cases) {
    const got = said.get(c.id);
    const want = [...c.label.problems].sort().join(",");
    const have = got === undefined ? "no answer" : [...got.problems].sort().join(",");
    if (have === want) continue;
    failures.push({ case: c.id, kind: got === undefined ? "empty" : "wrong-target", detail: `want [${want}] got [${have}]` });
    o.log(`  ✗ ${c.id}: want [${want}] got [${have}]  ${got?.why ?? ""}`);
  }
  const pairs = (f: (x: { people: boolean; problems: ReadonlyArray<Problem> }) => boolean) => answered.map((c) => [f(said.get(c.id)!), f(c.label)] as const);
  o.log(`bad still?     ${precisionRecall(pairs((x) => x.problems.length > 0))}`);
  for (const p of Problem.options) o.log(`${p.padEnd(14)} ${precisionRecall(pairs((x) => x.problems.includes(p)))}`);
  o.log(`person in it?  ${precisionRecall(pairs((x) => x.people))}`);
  if (ms > 0) o.log(`${(ms / 1000 / cases.length).toFixed(1)} s a picture, model load included`);
  return { passed: cases.length - failures.length, total: cases.length, failures };
}
