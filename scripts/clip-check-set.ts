/**
 * The clip check on a folder of raw clips, against their labels by eye (ADR 0031 addendum):
 *   bun run scripts/clip-check-set.ts ~/Lab/refs/evidence/clip-check-set
 * Prints clip, measures, verdict and label; the numbers go to test/fixtures/clip-check-set.ts.
 */
import { readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clipVerdict, measureClip, thumbs } from "@shared/cinemagraph.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

const dir = process.argv[2];
if (dir === undefined) throw new Error("usage: bun run scripts/clip-check-set.ts <dir with *.avi and labels.json>");
const labels = JSON.parse(readFileSync(join(dir, "labels.json"), "utf8")) as Record<string, { label?: string }>;
const { path: ffmpeg } = await resolveFfmpeg();
console.log("clip            moving  drift  colour  verdict  label");
for (const f of readdirSync(dir).filter((f) => f.endsWith(".avi")).sort()) {
  const m = measureClip(await thumbs(ffmpeg, join(dir, f), join(tmpdir(), `avs-clipcheck-${process.pid}.rgb`)));
  const verdict = clipVerdict(m) === undefined ? "keep" : "drop";
  const label = labels[f]?.label ?? "?";
  console.log(`${f.replace(/\.avi$/u, "").padEnd(15)} ${m.movingArea.toFixed(2).padStart(6)} ${m.drift.toFixed(1).padStart(6)} ${m.colourDrift.toFixed(1).padStart(7)}  ${verdict.padEnd(7)}  ${label}${verdict === label ? "" : "  ✗"}`);
}
