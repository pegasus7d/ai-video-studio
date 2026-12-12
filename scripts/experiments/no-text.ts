import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import flux from "@providers/image/mlx-flux2-klein.ts";
import { streamJsonl } from "@core/sidecar.ts";
import { ocrWords } from "@shared/ocr.ts";
import { noText, PHOTO, textIn, TEXT_WORDS } from "@shared/no-text.ts";

/**
 * Does FLUX still draw fake lettering? (docs/experiments.md, "No fake text in pictures")
 *
 *   bun scripts/experiments/no-text.ts before   # the 6 'why the sky is blue' prompts as qwen wrote them
 *   bun scripts/experiments/no-text.ts after    # scrubbed, through the real provider: OCR + one retry
 *
 * Same seeds (0..5, the run's), size (720x1280: the character profile's genScale 0.67 on
 * a 1080x1920 short) and steps as run_mxkait9n. Counts images whose OCR reads text.
 * One mode per hold of the heavy lock.
 */
const mode = process.argv[2];
if (mode !== "before" && mode !== "after") throw new Error("usage: no-text.ts before|after");
const SKY = JSON.parse(readFileSync(resolve(import.meta.dir, "no-text-prompts.json"), "utf8")) as string[];
const out = resolve("artifacts/no-text", mode);
mkdirSync(out, { recursive: true });
const pathOf = (i: number): string => `${out}/${i}.png`;
const notes: string[] = [];
const started = performance.now();

if (mode === "before") {
  const jobs = SKY.map((prompt, i) => ({
    unitId: String(i), prompt, width: 720, height: 1280, seed: i, steps: 4, outPath: pathOf(i),
  }));
  const python = resolve("sidecars/.venv/bin/python");
  for await (const e of streamJsonl(python, ["-I", resolve("sidecars/mlx_image.py")], jobs, {})) {
    if (e.type === "fatal" || (e.type === "result" && !e.ok)) throw new Error(JSON.stringify(e));
  }
} else {
  const units = SKY.map((prompt, i) => ({
    unitId: String(i), seed: i, inputHash: `sky${i}`, input: { prompt: noText(prompt), width: 1080, height: 1920 },
  }));
  const ctx = {
    artifactPath: (_s: string, unitId: string) => pathOf(Number(unitId)),
    report: (unitId: string, message: string) => { if (unitId !== "image") notes.push(`${unitId}: ${message}`); },
    signal: new AbortController().signal,
  };
  for await (const r of flux.run(units as never, flux.params.parse({ steps: 4, genScale: 0.67 }), ctx as never)) {
    if (!r.ok) throw new Error(r.error);
  }
}

let withText = 0;
for (const i of SKY.keys()) {
  const words = textIn(await ocrWords(pathOf(i), resolve(out, "ocr"), PHOTO));
  if (words.length >= TEXT_WORDS) withText++;
  console.log(`${i}: ${words.length >= TEXT_WORDS ? "TEXT" : "clean"}  ${words.join(" ")}`);
}
console.log(notes.join("\n"));
console.log(`${mode}: ${withText}/${SKY.length} images read text; ${((performance.now() - started) / 1000).toFixed(0)} s`);
