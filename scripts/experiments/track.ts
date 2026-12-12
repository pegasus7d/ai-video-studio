import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Provider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import landmarksMp from "@providers/landmarks/mediapipe-tasks.ts";
import selfie from "@providers/matte/mediapipe-selfie.ts";
import sam2 from "@providers/matte/sam2-tiny.ts";
import ffScene from "@providers/shots/ffmpeg-scene.ts";
import psd from "@providers/shots/pyscenedetect-content.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import type { z } from "zod";
import { LandmarkTracks, type LandmarksOut, type MatteOut, type ShotsOut } from "@shared/tracks.ts";
import { probeFile } from "@shared/video-probe.ts";
import { cutScore, maskIoU, masksIoU, median, pointError, TrackCorpus } from "@scripts/experiments/track-score.ts";

/**
 * Corpus `track` (plan 07 §3.2, §4.8, slice S12): every analysis provider over every
 * clip in `evals/track/`, one provider at a time (one heavy model resident, CLAUDE.md).
 * Per provider: share of frames measured, seconds of analysis per second of footage,
 * load time, peak memory; and, where the clip has labels, fingertip error (fraction of
 * width) and matte IoU. Without labels, a matte's frame-to-frame IoU (stability) and
 * the two mattes' agreement are printed — neither is accuracy, and the row says so.
 *
 *   bun run scripts/experiments/track.ts [--only <provider id>] [--fps 15]
 *
 * `--only` keeps the other providers' rows in latest.json: run one provider per job.
 */
type ShotsOutT = z.infer<typeof ShotsOut>;
type MatteOutT = z.infer<typeof MatteOut>;
type LandmarksOutT = z.infer<typeof LandmarksOut>;
const DIR = "evals/track";
const OUT = resolve(DIR, "out");
const flag = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? undefined : process.argv[i + 1]; };
const fps = Number(flag("fps") ?? 15);
const only = flag("only");
const corpus = TrackCorpus.parse(JSON.parse(readFileSync(join(DIR, "cases.json"), "utf8")));
const cases = corpus.cases.filter((c) => c.awaiting === undefined);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
mkdirSync(OUT, { recursive: true });

for (const c of corpus.cases.filter((x) => x.awaiting === "owner")) console.log(`skip ${c.id}: awaiting the owner's clip (${c.breaks})`);

interface Unit { id: string; clipPath: string; durationMs: number }
const units: Unit[] = await Promise.all(cases.map(async (c) => {
  const clipPath = resolve(DIR, c.clip);
  return { id: c.id, clipPath, durationMs: (await probeFile(clipPath)).durationMs };
}));

/** One provider over every clip; wall time per clip is the gap between its yields. */
async function measure<O>(p: Provider<never, unknown>, params: unknown): Promise<Map<string, { out: O; wallMs: number }>> {
  const ctx = { signal: new AbortController().signal, report: () => undefined,
    artifactPath: (_s: string, u: string, _h: string, ext: string) => join(OUT, `${p.meta.id.replace("/", "-")}-${u}.${ext}`) };
  const got = new Map<string, { out: O; wallMs: number }>();
  let t = performance.now();
  const work = units.map((u) => ({ unitId: u.id, inputHash: u.id, seed: 0, input: { clipPath: u.clipPath, durationMs: u.durationMs } }));
  for await (const r of p.run(work as never, params as never, ctx as never)) {
    const now = performance.now();
    if (!r.ok) console.log(`  ${p.meta.id} ${r.unitId}: FAILED ${r.error.slice(0, 300)}`);
    else got.set(r.unitId, { out: r.out as O, wallMs: now - t });
    t = now;
  }
  return got;
}

async function greyFrames(path: string, w: number, h: number): Promise<Uint8Array[]> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const dir = join(OUT, "raw");
  mkdirSync(dir, { recursive: true });
  const raw = join(dir, "m.gray");
  await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", path, "-f", "rawvideo", "-pix_fmt", "gray", raw]);
  const buf = new Uint8Array(readFileSync(raw));
  return Array.from({ length: Math.floor(buf.length / (w * h)) }, (_, i) => buf.subarray(i * w * h, (i + 1) * w * h));
}

const rows: Record<string, unknown>[] = [];
const speed = (got: Map<string, { wallMs: number; out: { loadMs?: number } }>, id: string) => {
  const g = got.get(id);
  const u = units.find((x) => x.id === id)!;
  return g === undefined ? undefined : r3(g.wallMs / u.durationMs);
};

const providers: Array<[Provider<never, unknown>, "landmarks" | "matte" | "shots"]> = [
  [landmarksMp as never, "landmarks"], [selfie as never, "matte"], [sam2 as never, "matte"],
  [psd as never, "shots"], [ffScene as never, "shots"],
];
for (const [p, kind] of providers) {
  if (only !== undefined && p.meta.id !== only) continue;
  const avail = await p.isAvailable();
  if (!avail.ok) { console.log(`skip ${p.meta.id}: ${avail.reason}`); continue; }
  console.log(`${p.meta.id} …`);
  const params = p.params.parse(kind === "shots" ? {} : { fps });
  const got = await measure<Record<string, unknown>>(p, params);
  for (const u of units) {
    const g = got.get(u.id);
    const c = cases.find((x) => x.id === u.id)!;
    const row: Record<string, unknown> = { provider: p.meta.id, clip: u.id, sPerS: speed(got as never, u.id) };
    if (g === undefined) { rows.push({ ...row, failed: true }); continue; }
    if (kind === "shots") {
      const found = (g.out as unknown as ShotsOutT).shots.slice(1).map((s) => s.startMs);
      Object.assign(row, { cuts: found.length, ...(c.labels?.cuts === undefined ? {} : cutScore(found, c.labels.cuts, 30)) });
    }
    else {
      const o = g.out as unknown as LandmarksOutT | MatteOutT;
      Object.assign(row, { measured: r3(o.measured / Math.max(1, o.frames)), loadMs: o.loadMs, peakGB: o.peakMemoryGB });
    }
    if (kind === "landmarks") {
      const tracks = LandmarkTracks.parse(JSON.parse(readFileSync((g.out as unknown as LandmarksOutT).tracksPath, "utf8")));
      const scored = (c.labels?.points ?? []).map((l) => pointError(tracks, l));
      const errs = scored.flatMap((s) => (s.found ? [s.error] : []));
      Object.assign(row, { points: scored.length, missed: scored.length - errs.length, fingertipMedian: errs.length ? r3(median(errs)) : null });
    }
    if (kind === "matte") {
      const o = g.out as unknown as MatteOutT;
      const frames = await greyFrames(o.maskPath, o.width, o.height);
      const step = frames.slice(1).map((f, i) => masksIoU(frames[i]!, f));
      const ious = (c.labels?.masks ?? []).map((m) => maskIoU(frames[Math.min(frames.length - 1, Math.round((m.tMs * fps) / 1000))]!, o.width, o.height, m.polygon));
      Object.assign(row, { stability: r3(median(step)), masks: ious.length, iouMedian: ious.length ? r3(median(ious)) : null });
    }
    rows.push(row);
  }
}

// Each `--only` run is its own job under the shared heavy lock, so rows of providers not
// run this time are kept from latest.json, and agreement is read from the masks on disk.
const LATEST = join(DIR, "latest.json");
const ran = new Set(rows.map((r) => r["provider"]));
const kept = (only === undefined || !existsSync(LATEST) ? [] : (JSON.parse(readFileSync(LATEST, "utf8")) as { rows: Record<string, unknown>[] }).rows)
  .filter((r) => !ran.has(r["provider"]) && r["provider"] !== "selfie∩sam2");
for (const r of rows) console.log(JSON.stringify(r));

// Agreement of the two mattes, per clip: not accuracy, a sign of where they differ.
for (const u of units) {
  const [pa, pb] = ["mediapipe-selfie", "sam2-tiny"].map((m) => join(OUT, `${m}-${u.id}.mkv`)) as [string, string];
  if (!existsSync(pa) || !existsSync(pb)) continue;
  const { width, height } = await probeFile(pa);
  const [a, b] = [await greyFrames(pa, width, height), await greyFrames(pb, width, height)];
  const row = { provider: "selfie∩sam2", clip: u.id, agreement: r3(median(a.map((f, i) => (b[i] === undefined ? 0 : masksIoU(f, b[i]!))))) };
  console.log(JSON.stringify(row));
  rows.push(row);
}
writeFileSync(LATEST, `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), fps, rows: [...kept, ...rows] }, null, 1)}\n`);
