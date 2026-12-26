/** The picture judge on `image-ab.ts` output: bun run scripts/experiments/image-ab-judge.ts <dir>... */
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import judge from "@providers/judge/ollama-qwen3-vl.ts";
import { sayProblems } from "@shared/picture-check.ts";
import prompts from "./image-ab-prompts.json";

const dirs = process.argv.slice(2);
const units = dirs.flatMap((dir) => prompts.map((p, i) => ({ dir, p, path: join(dir, `${String(i).padStart(2, "0")}.png`) })))
  .filter((x) => existsSync(x.path))
  .map(({ p, path }) => ({ unitId: path, inputHash: "ab", seed: 0, input: { path, at: "still" as const, ...p } }));
const ctx = { workDir: mkdtempSync(join(tmpdir(), "avs-ab-")), signal: new AbortController().signal, report: () => {}, recordLlm: () => {} };
// The unit id is a path here, and the provider names scratch files by it.
const named = units.map((u, i) => ({ ...u, unitId: `ab-${i}` }));
for await (const r of judge.run(named, judge.params.parse({}), ctx as never)) {
  const path = units[Number(r.unitId.slice(3))]?.unitId;
  console.log(path?.split("/").slice(-2).join("/"), r.ok ? `${r.out.problems.join(",") || "ok"} | ${sayProblems(r.out) || r.out.seen}` : r.error);
}
await judge.unload?.();
