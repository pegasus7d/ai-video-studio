/**
 * One reel's sound three ways: no bed, ffmpeg/bed, ACE-Step (ADR 0035).
 *
 *   bun run scripts/experiments/music-beds.ts <timeline.json> <film.mp4> <out dir> <mood> [seed] [arms]
 *
 * Mixes with the renderer's own graph and muxes each mix over the film's picture. The ducked
 * bed is the mix minus the voice, before it is levelled: the sum is linear, so what is left is the bed.
 * Heavy (it runs the music model): take the shared lock.
 */
import { mkdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { TimelineV1 } from "@core/timeline.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { audioFilter, mixGain, mixGraph } from "@shared/audio-graph.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { loudnessOf } from "@shared/music-bed.ts";
import { readMonoPcm } from "@shared/wav.ts";
import ace from "@providers/music/mlx-ace-step-1.5.ts";
import drone from "@providers/music/ffmpeg-bed.ts";

const [timelinePath = "", film = "", outDir = "", mood = "calm", seed = "0", arms = "none,ffmpeg,ace"] = process.argv.slice(2);
const timeline = TimelineV1.parse(JSON.parse(await readFile(timelinePath, "utf8")));
const store = resolve(dirname(timelinePath), "../..");
const ffmpeg = (await resolveFfmpeg()).path;
await mkdir(outDir, { recursive: true });
const durationMs = timeline.segments.reduce((t, s) => t + s.durationMs, 0);
const voice = timeline.audio.filter((t) => t.role !== "music");
const pathOf = (id: string): string => { const p = timeline.assets[id]!; return isAbsolute(p) ? p : join(store, p); };

const ctx = (arm: string) => ({
  workDir: join(outDir, "work"), signal: new AbortController().signal, report: (_: string, m: string) => console.error(m),
  artifactPath: () => join(outDir, `bed-${arm}.wav`),
}) as never;
const unit = { unitId: "music-0000", inputHash: "evidence0000", seed: Number(seed), input: { durationMs, mood: "calm", gainDb: -17 } };

async function mix(tracks: ReadonlyArray<Parameters<typeof audioFilter>[0][number]>, paths: string[], out: string, levelled: boolean): Promise<void> {
  const graph = levelled ? audioFilter(tracks, { gainDb: await mixGain(ffmpeg, tracks, paths) })! : `${mixGraph(tracks, 1)},aresample=48000[a]`;
  await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "color=s=16x16:d=1", ...paths.flatMap((p) => ["-i", p]),
    "-filter_complex", graph, "-map", "[a]", "-c:a", "pcm_f32le", out]);
}
const db = (x: Float32Array): number => 10 * Math.log10(x.reduce((t, v) => t + v * v, 0) / x.length + 1e-12);

const rows: unknown[] = [];
for (const arm of arms.split(",")) {
  const started = Date.now();
  let bed: string | undefined;
  if (arm !== "none") {
    const provider = arm === "ace" ? ace : drone;
    for await (const r of provider.run([unit], provider.params.parse({ mood }) as never, ctx(arm))) {
      if (!r.ok) throw new Error(r.error);
      bed = r.out.audioPath;
    }
  }
  const bedMs = Date.now() - started;
  const tracks = [...voice, ...(bed === undefined ? [] : [{ id: "bed", assetId: "bed", role: "music" as const, startMs: 0, gainDb: -17 }])];
  const paths = [...voice.map((t) => pathOf(t.assetId)), ...(bed === undefined ? [] : [bed])];
  const [final, raw, dry] = ["mix", "raw", "dry"].map((n) => join(outDir, "work", `${n}-${arm}.wav`)) as [string, string, string];
  await mkdir(join(outDir, "work"), { recursive: true });
  await mix(tracks, paths, final, true);
  await runOrThrow(ffmpeg, ["-y", "-i", film, "-i", final, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "320k", join(outDir, `reel-${arm}.mp4`)]);

  const row: Record<string, unknown> = { arm, seconds: durationMs / 1000, makeBedMs: bedMs, finalLufs: await loudnessOf(ffmpeg, final) };
  if (bed !== undefined) {
    await mix(tracks, paths, raw, false);
    await mix(voice, paths.slice(0, -1), dry, false);
    const [all, said, file] = await Promise.all([raw, dry, bed].map((p) => readMonoPcm(ffmpeg, p, 24_000)));
    // 100 ms windows: "speech" where the voice is within 25 dB of its loudest window.
    const win = 2400, n = Math.floor(Math.min(all!.length, file!.length) / win);
    const at = (x: Float32Array, i: number) => x.subarray(i * win, (i + 1) * win);
    const levels = Array.from({ length: n }, (_, i) => ({
      voice: i * win < said!.length ? db(at(said!, i)) : -120,
      duck: db(at(all!, i).map((v, k) => v - (said![i * win + k] ?? 0))) - (db(at(file!, i)) - 17),
      bed: db(at(all!, i).map((v, k) => v - (said![i * win + k] ?? 0))),
    }));
    const loud = Math.max(...levels.map((l) => l.voice)) - 25;
    const mean = (xs: number[]): number => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;
    const speech = levels.filter((l) => l.voice > loud), pause = levels.filter((l) => l.voice <= loud);
    Object.assign(row, {
      bedFileLufs: await loudnessOf(ffmpeg, bed), duckInSpeechDb: mean(speech.map((l) => l.duck)), duckInPausesDb: mean(pause.map((l) => l.duck)),
      voiceOverBedInSpeechDb: mean(speech.map((l) => l.voice - l.bed)), lastHalfSecondDb: Math.round(db(file!.subarray(file!.length - 12_000))),
    });
  }
  rows.push(row);
  console.log(JSON.stringify(row));
}
await Bun.write(join(outDir, "numbers.json"), JSON.stringify(rows, null, 2));
