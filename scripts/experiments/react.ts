import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import landmarks from "@providers/landmarks/mediapipe-tasks.ts";
import { handSummary } from "@shared/tracks-summary.ts";
import { LandmarkTracks } from "@shared/tracks.ts";
import { probeFile } from "@shared/video-probe.ts";
import { reactScore } from "@scripts/experiments/react-score.ts";
import { TrackCorpus } from "@scripts/experiments/track-score.ts";

/**
 * Corpus `react` (plan 07 §3.2, S13): does `star-particles`, placed where `read_tracks`
 * finds a reach, fire on the labelled reach and clear its radius? One heavy model
 * (MediaPipe) unless `--reuse` reads the tracks `track.ts` left. See evals/react/README.md.
 *
 *   bun run scripts/experiments/react.ts [--reuse]
 */
const Cases = z.strictObject({ cases: z.array(z.strictObject({
  id: z.string(), track: z.string(), reachMs: z.number().int().nonnegative().optional() })) });
const DIR = "evals/react";
const TRACK = "evals/track";
const FPS = 30;
const reuse = process.argv.includes("--reuse");
const cases = Cases.parse(JSON.parse(readFileSync(join(DIR, "cases.json"), "utf8"))).cases;
const clips = TrackCorpus.parse(JSON.parse(readFileSync(join(TRACK, "cases.json"), "utf8"))).cases;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

async function tracksOf(id: string): Promise<LandmarkTracks> {
  const saved = resolve(TRACK, "out", `mediapipe-tasks-${id}.json`);
  if (reuse && existsSync(saved)) return LandmarkTracks.parse(JSON.parse(readFileSync(saved, "utf8")));
  const clipPath = resolve(TRACK, clips.find((c) => c.id === id)!.clip);
  const ctx = { signal: new AbortController().signal, report: () => undefined, artifactPath: () => saved };
  const work = [{ unitId: id, inputHash: id, seed: 0, input: { clipPath, durationMs: (await probeFile(clipPath)).durationMs } }];
  for await (const r of landmarks.run(work, landmarks.params.parse({}), ctx as never)) {
    if (!r.ok) throw new Error(`${id}: ${r.error}`);
    return LandmarkTracks.parse(JSON.parse(readFileSync(r.out.tracksPath, "utf8")));
  }
  throw new Error(`${id}: no result`);
}

if (!reuse && !(await landmarks.isAvailable()).ok) throw new Error("mediapipe/tasks is not available: bun run sidecar:install");
const rows = [];
for (const c of cases) {
  const tracks = await tracksOf(c.track);
  const reaches = handSummary(tracks.frames, tracks.fps).reaches;
  // Where a director reading read_tracks puts the effect: the reach nearest the label, else every reach.
  const placed = c.reachMs === undefined ? reaches.map((r) => r.tMs)
    : reaches.length === 0 ? [] : [reaches.reduce((a, b) => (Math.abs(b.tMs - c.reachMs!) < Math.abs(a.tMs - c.reachMs!) ? b : a)).tMs];
  const scores = placed.map((placedMs) => ({ placedMs, ...reactScore(tracks, { placedMs, fps: FPS, ...(c.reachMs === undefined ? {} : { labelMs: c.reachMs }) }) }));
  rows.push({ id: c.id, reachMs: c.reachMs ?? null, reaches: reaches.length, scores });
  console.log(`${c.id}: ${reaches.length} reach(es)${c.reachMs === undefined ? " (no label)" : ""} ${scores.map((s) =>
    `@${s.placedMs}ms fired ${s.fireMs ?? "never"}${s.errorFrames === undefined ? "" : ` (${s.errorFrames} frames off)`} left ${r3(s.left)} of ${s.inside}`).join("; ")}`);
}
const labelled = rows.filter((r) => r.reachMs !== null);
const within = labelled.filter((r) => r.scores.some((s) => (s.errorFrames ?? Infinity) <= 3)).length;
const all = rows.flatMap((r) => r.scores);
const left = all.length === 0 ? 0 : r3(all.reduce((a, s) => a + s.left, 0) / all.length);
writeFileSync(join(DIR, "latest.json"), `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), reuse, rows }, null, 2)}\n`);
console.log(`\nreact: fired within ±3 frames on ${within}/${labelled.length} labelled; mean share left the radius 10 frames on: ${left} (${all.length} effects)`);
