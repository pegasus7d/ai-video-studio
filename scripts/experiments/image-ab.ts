/**
 * Two image models on the same ten prompts and seeds (ADR 0036), one model per call so the
 * heavy lock is held for one model at a time:
 *   bun run scripts/experiments/image-ab.ts <mlx/flux2-klein|mlx/z-image-turbo> <out dir> [first] [count] [params json]
 * Writes <n>.png and results-<first>.json: seconds since the still before (the first
 * includes the model load) and MLX's own peak.
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Provider } from "@core/provider.ts";
import flux from "@providers/image/mlx-flux2-klein.ts";
import zimage from "@providers/image/mlx-z-image-turbo.ts";
import prompts from "./image-ab-prompts.json";

const [id = "", dir = "", first = "0", count = "10", raw = "{}"] = process.argv.slice(2);
const found = [flux, zimage].find((p) => p.meta.id === id) as Provider<"image", unknown> | undefined;
if (found === undefined || dir === "") throw new Error("usage: image-ab.ts <provider id> <out dir> [first] [count] [params json]");
mkdirSync(dir, { recursive: true });
const from = Number(first);
const units = prompts.slice(from, from + Number(count)).map((p, i) => ({
  unitId: String(from + i).padStart(2, "0"), inputHash: "ab", seed: 100 + from + i, input: { prompt: p.prompt, width: 1080, height: 1920 },
}));
const params = found.params.parse({ ...(id === flux.meta.id ? { genScale: 0.67 } : {}), ...(JSON.parse(raw) as object) });
const notes: string[] = [];
const ctx = { signal: new AbortController().signal, artifactPath: (_s: string, unit: string) => resolve(dir, `${unit}.raw.png`),
  report: (_u: string, m: string) => { if (/text in image|still reads|peak/u.test(m)) notes.push(`${_u}: ${m}`); } };
const rows = [];
let last = Date.now();
for await (const r of found.run(units, params, ctx as never)) {
  const seconds = Math.round((Date.now() - last) / 100) / 10;
  last = Date.now();
  if (r.ok) copyFileSync(r.out.imagePath, join(dir, `${r.unitId}.png`));
  rows.push({ unit: r.unitId, seconds, ...(r.ok ? { size: `${r.out.width}x${r.out.height}`, peakGB: r.out.peakMemoryGB } : { error: r.error }) });
  process.stdout.write(`${JSON.stringify(rows.at(-1))}\n`);
}
writeFileSync(join(dir, `results-${from}.json`), JSON.stringify({ id, params, rows, notes }, null, 1));
