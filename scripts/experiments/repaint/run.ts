/**
 * One kit shot through the repaint provider, as a film would ask for it (ADR 0039):
 *
 *   bun run scripts/experiments/repaint/run.ts <shot> <out dir> [--max-frames 65]
 *
 * The still (FLUX.2 klein, from the shot's `picture`) is kept if it is already there. Heavy:
 * run it under the shared lock, with the AVS_* variables of docs/08-running.md in a worktree.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import image from "@providers/image/mlx-flux2-klein.ts";
import repaint from "@providers/video/sdcpp-wan2.1-vace-1.3b-repaint.ts";
import { loadKit } from "@shared/world-kit.ts";

const [name, to, flag, cap] = process.argv.slice(2);
const spec = name === undefined ? undefined : loadKit().shots[name]?.repaint;
if (name === undefined || to === undefined || spec === undefined) throw new Error("usage: run.ts <a shot with `repaint` in world.yaml> <out dir> [--max-frames 65]");
const out = resolve(to);
mkdirSync(out, { recursive: true });
const ctx = {
  artifactPath: (stage: string, unitId: string, _hash: string, ext: string) => join(out, `${unitId}-${stage}.${ext}`),
  report: (_unit: string, message: string) => console.log(message), signal: new AbortController().signal,
} as never;
const canvas = { width: 1080, height: 1920 };
const base = { unitId: name, inputHash: "proof", seed: 7 };

const still = join(out, `${name}-image.png`);
if (!existsSync(still)) {
  const t0 = performance.now();
  for await (const r of image.run([{ ...base, input: { prompt: spec.picture, ...canvas } }] as never, image.params.parse({ steps: 4, genScale: 0.67 }), ctx)) console.log(JSON.stringify(r));
  console.log(`still: ${Math.round((performance.now() - t0) / 1000)}s`);
}
const t0 = performance.now();
const params = repaint.params.parse(flag === "--max-frames" ? { maxFrames: Number(cap) } : {});
for await (const r of repaint.run([{ ...base, input: { imagePath: still, prompt: spec.motion, durationMs: 4500, ...canvas, world: name } }] as never, params, ctx)) console.log(JSON.stringify(r));
console.log(`repaint: ${Math.round((performance.now() - t0) / 1000)}s`);
process.exit(existsSync(join(out, `${name}-video.mp4`)) ? 0 : 1);
