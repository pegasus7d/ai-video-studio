import { mkdirSync, writeFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { streamJsonl } from "@core/sidecar.ts";
import { ocrWords } from "@shared/ocr.ts";
import { NO_TEXT_TAIL, noText, PHOTO, textIn, TEXT_WORDS } from "@shared/no-text.ts";

/**
 * FLUX told what is NOT there against FLUX told what is (inference audit, B2): 20 recorded
 * image prompts, seeds 0-19, one try each, no retry. Counts images OCR reads words in; the
 * contact sheet is for counting people in the 8 animal pictures by eye.
 *
 *   AVS_PYTHON=... bun scripts/experiments/positive-prompts.ts <arm: names the folder> <image tail> <animal-story tail>
 */
const [arm, tail, animalTail] = process.argv.slice(2);
if (arm === undefined || tail === undefined || animalTail === undefined) throw new Error("usage: positive-prompts.ts <arm> <image tail> <animal-story tail>");
// immutable: a WAL database nobody has open cannot be opened plain read-only.
const db = new Database(`file:${join(homedir(), "Lab/ai-video-studio/artifacts/manifest.db")}?immutable=1`, { readonly: true });
const from = (run: string, n: number): string[] => {
  const row = db.query("select a.out from artifacts a join run_artifacts r on r.artifact_id=a.id where r.run_id=? and a.stage='beats'").get(run) as { out: string };
  return (JSON.parse(row.out) as { beats: Array<{ imagePrompt: string }> }).beats.slice(0, n).map((b) => b.imagePrompt);
};
// 6 sky (lettering-prone), 2 spectrum, 2 volcano, 2 aqueduct; then 3 ants, 3 elephant, 2 eagle.
const scenes = [...from("run_mxkait9n", 6), ...from("run_mxkf2akz", 2), ...from("run_mxkyob4g", 2), ...from("run_mxk99ypo", 2)];
const animals = [...from("run_mxls9zgc", 3), ...from("run_mxluh8u1", 3), ...from("run_mxm1tbi5", 2)];
const prompts = [...scenes, ...animals].map((p) => noText(p.replace(/,? no people/u, animalTail)).slice(0, -NO_TEXT_TAIL.length) + tail);

const out = resolve("artifacts/positive-prompts", arm);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "prompts.json"), JSON.stringify(prompts, null, 1));
const jobs = prompts.map((prompt, i) => ({ unitId: String(i), prompt, width: 576, height: 1024, seed: i, steps: 4, outPath: join(out, `${String(i).padStart(2, "0")}.png`) }));
const started = performance.now();
for await (const e of streamJsonl(process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python"), ["-I", resolve("sidecars/mlx_image.py")], jobs, {})) {
  if (e.type === "fatal" || (e.type === "result" && !e.ok)) throw new Error(JSON.stringify(e));
}
const lettered: string[] = [];
for (const j of jobs) {
  const words = textIn(await ocrWords(j.outPath, join(out, "ocr"), PHOTO));
  if (words.length >= TEXT_WORDS) lettered.push(`${j.unitId}: ${words.slice(0, 6).join(" ")}`);
}
console.log(`${arm}: ${lettered.length}/${jobs.length} read text; ${((performance.now() - started) / 1000).toFixed(0)} s\n${lettered.join("\n")}`);
