import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { parseTimeline, type Timeline } from "@core/timeline.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { loudnessOf, probeFile } from "@shared/video-probe.ts";
import { verifyRender } from "@shared/render-verify.ts";

/**
 * Corpus `render-verify` (plan 07 §3.2, slice S2): 8 seeded broken renders and 4 good.
 *
 * Each case is a Timeline (what was asked for) and a file built by ffmpeg from lavfi
 * sources (what came out). The fault is seeded on purpose, so the label is exact and
 * the corpus needs no model and no fixture on disk — it is rebuilt in seconds.
 *
 * Baseline: what today's tools flag on their own. `check_film` reads only the
 * Timeline, which is identical for a good and a broken file, so it can flag none of
 * these; `probe_video` flags a file it cannot read and a silent one (`silent: true`).
 *
 *   bun run scripts/experiments/render-verify.ts
 */
interface Spec { w: number; h: number; fps: number; s: number }
export interface Case {
  readonly name: string;
  readonly broken: boolean;
  readonly asked: Spec;
  readonly made: Spec & { audio: "tone" | "silent" | "none"; cutTail?: number };
}

const A: Spec = { w: 320, h: 180, fps: 30, s: 4 };
const tone = (s: Spec): Case["made"] => ({ ...s, audio: "tone" });

export const CASES: ReadonlyArray<Case> = [
  { name: "truncated-2s", broken: true, asked: A, made: tone({ ...A, s: 2 }) },
  { name: "truncated-1s", broken: true, asked: A, made: tone({ ...A, s: 3 }) },
  { name: "fps-25", broken: true, asked: A, made: tone({ ...A, fps: 25 }) },
  { name: "fps-24", broken: true, asked: A, made: tone({ ...A, fps: 24 }) },
  { name: "silent-track", broken: true, asked: A, made: { ...A, audio: "silent" } },
  { name: "no-audio-stream", broken: true, asked: A, made: { ...A, audio: "none" } },
  { name: "undecodable-tail", broken: true, asked: A, made: { ...tone(A), cutTail: 0.3 } },
  { name: "wrong-size", broken: true, asked: A, made: tone({ ...A, w: 640, h: 360 }) },
  { name: "good-4s", broken: false, asked: A, made: tone(A) },
  { name: "good-3s", broken: false, asked: { ...A, s: 3 }, made: tone({ ...A, s: 3 }) },
  { name: "good-25fps", broken: false, asked: { ...A, fps: 25 }, made: tone({ ...A, fps: 25 }) },
  { name: "good-360p", broken: false, asked: { ...A, w: 640, h: 360 }, made: tone({ ...A, w: 640, h: 360 }) },
];

export const timelineOf = (s: Spec): Timeline => parseTimeline({
  version: 1,
  canvas: { width: s.w, height: s.h, fps: s.fps },
  assets: { a: "a.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: s.s * 1000,
    shots: [{ id: "shot-0000", assetId: "a", startMs: 0, durationMs: s.s * 1000,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.9, h: 0.9 } }],
    captions: [],
  }],
  audio: [{ id: "n0", assetId: "a", role: "narration", startMs: 0, gainDb: 0 }],
});

export async function build(c: Case, dir: string): Promise<string> {
  const bin = (await resolveFfmpeg()).path;
  const m = c.made;
  const out = join(dir, `${c.name}.mp4`);
  const audioIn = m.audio === "tone" ? [`sine=frequency=440:duration=${m.s}`]
    : m.audio === "silent" ? [`anullsrc=r=48000:cl=stereo:d=${m.s}`] : [];
  await runCommand(bin, [
    "-y", "-v", "error",
    "-f", "lavfi", "-i", `testsrc=size=${m.w}x${m.h}:rate=${m.fps}:duration=${m.s}`,
    ...audioIn.flatMap((a) => ["-f", "lavfi", "-i", a]),
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    ...(audioIn.length > 0 ? ["-c:a", "aac", "-t", String(m.s)] : []),
    "-movflags", "+faststart", out,
  ]);
  if (m.cutTail !== undefined) {
    const bytes = readFileSync(out);
    writeFileSync(out, bytes.subarray(0, Math.floor(bytes.length * (1 - m.cutTail))));
  }
  return out;
}

/** What probe_video, as it stands, flags without a person comparing numbers. */
async function baselineFlags(path: string): Promise<boolean> {
  try {
    const p = await probeFile(path);
    return p.hasAudio ? (await loudnessOf(path)).silent : false;
  } catch {
    return true;
  }
}

export interface Row { name: string; broken: boolean; baseline: boolean; verify: boolean; problems: string[] }

export async function score(dir = mkdtempSync(join(tmpdir(), "render-verify-"))): Promise<Row[]> {
  const rows: Row[] = [];
  for (const c of CASES) {
    const path = await build(c, dir);
    const v = await verifyRender(timelineOf(c.asked), path);
    rows.push({
      name: c.name, broken: c.broken, baseline: await baselineFlags(path),
      verify: Object.values(v.evidence).includes("failed"), problems: v.problems,
    });
  }
  return rows;
}

export function tally(rows: ReadonlyArray<Row>, key: "baseline" | "verify"): { caught: number; falseAlarms: number } {
  return {
    caught: rows.filter((r) => r.broken && r[key]).length,
    falseAlarms: rows.filter((r) => !r.broken && r[key]).length,
  };
}

if (import.meta.main) {
  const t0 = performance.now();
  const rows = await score();
  for (const r of rows) {
    console.log(`${r.name.padEnd(18)} broken=${r.broken} baseline=${r.baseline} verify=${r.verify}  ${r.problems.join("; ")}`);
  }
  const b = tally(rows, "baseline");
  const v = tally(rows, "verify");
  console.log(`baseline (probe_video + check_film): caught ${b.caught}/8, false ${b.falseAlarms}/4`);
  console.log(`verify_render:                       caught ${v.caught}/8, false ${v.falseAlarms}/4`);
  console.log(`wall ${Math.round(performance.now() - t0)} ms`);
}
