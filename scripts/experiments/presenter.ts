/**
 * The `presenter` batch eval (ADR 0026; docs/experiments.md): one 10 s talking clip of
 * characters/presenter/sheet/front.png, on real Kokoro narration from evals/character
 * (s01 then s02, cut at 10 s), with the time of every frame on this machine.
 *
 *   bun run scripts/experiments/presenter.ts [--fps 30]
 *
 * Writes evals/presenter/: line.wav, clip.mp4 (silent, as the pipeline makes it),
 * talking.mp4 (clip + voice, for the lip check), sheet.png (one frame a second) and
 * result.json. Heavy: run it under the shared heavy lock.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { streamJsonl } from "@core/sidecar.ts";
import { driveFrames } from "@shared/character/drive.ts";
import { loadRig } from "@shared/character/rig.ts";
import { mouthTrack } from "@shared/mouth-track.ts";
import { readMonoPcm } from "@shared/wav.ts";

const fps = Number(process.argv[process.argv.indexOf("--fps") + 1] ?? 30) || 30;
const out = resolve("evals/presenter");
mkdirSync(out, { recursive: true });
const run = (argv: string[]) => { const r = Bun.spawnSync(argv); if (r.exitCode !== 0) throw new Error(`${argv[0]}: ${r.stderr}`); };

type W = { word: string; startMs: number; endMs: number };
const cases = JSON.parse(readFileSync("evals/character/cases.json", "utf8")) as Array<{ id: string; words: W[] }>;
const s01 = cases.find((c) => c.id === "s01")!, s02 = cases.find((c) => c.id === "s02")!;
const line = join(out, "line.wav");
run(["ffmpeg", "-y", "-v", "error", "-i", "evals/character/s01.ogg", "-i", "evals/character/s02.ogg",
  "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1", "-t", "10", "-ac", "1", "-ar", "24000", line]);
const firstMs = Math.round(Number(new TextDecoder().decode(Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries",
  "format=duration", "-of", "csv=p=0", "evals/character/s01.ogg"]).stdout)) * 1000);
const words = [...s01.words, ...s02.words.map((w) => ({ ...w, startMs: w.startMs + firstMs, endMs: w.endMs + firstMs }))]
  .filter((w) => w.startMs < 10_000).map(({ startMs, endMs }) => ({ startMs, endMs: Math.min(endMs, 10_000) }));

const rig = loadRig("presenter");
if (rig.kind !== "portrait") throw new Error("presenter is not a portrait rig");
const pcm = await readMonoPcm("ffmpeg", line, 16_000);
const mouth = mouthTrack({ pcm, sampleRate: 16_000, fps, words });
const durationMs = Math.round((pcm.length / 16_000) * 1000);
const job = {
  unitId: "presenter-10s", portraitPath: resolve(rig.portraitPath), fps, ffmpeg: "ffmpeg",
  outPath: join(out, "clip.mp4"), stillPath: join(out, "still.png"),
  drive: driveFrames({ mouth, fps, durationMs, seed: 0, lipOpen: 100, blink: 30, swayDeg: 2 }),
};

const t0 = performance.now();
let loadMs = 0;
let result: Record<string, unknown> | undefined;
for await (const e of streamJsonl(resolve("sidecars/.venv/bin/python"), ["-I", resolve("sidecars/talk_liveportrait.py")], [job], {
  env: { AVS_LP_REPO: "vanch007/LivePortrait-MLX", AVS_LP_REVISION: "5bf3b818aef30ba62b2a22e7da7a18f288e93573" },
  onLog: (l) => process.stderr.write(`${l}\n`),
})) {
  if (e.type === "ready") loadMs = e.loadMs;
  if (e.type === "fatal") throw new Error(e.error);
  if (e.type === "result") { if (!e.ok) throw new Error(e.error); result = e; }
}
const wallS = (performance.now() - t0) / 1000;
run(["ffmpeg", "-y", "-v", "error", "-i", job.outPath, "-i", line, "-c:v", "copy", "-c:a", "aac", "-shortest", join(out, "talking.mp4")]);
run(["ffmpeg", "-y", "-v", "error", "-i", job.outPath, "-vf", `select='not(mod(n\\,${fps}))',scale=256:256,tile=5x2`, "-frames:v", "1", join(out, "sheet.png")]);

const frames = Number(result!["frames"]);
const summary = {
  date: new Date().toISOString().slice(0, 10), fps, frames, loadMs, wallS: Math.round(wallS * 10) / 10,
  framesPerSecond: Math.round((frames / (wallS - loadMs / 1000)) * 100) / 100,
  msPerFrame: result!["msPerFrame"], p95MsPerFrame: result!["p95MsPerFrame"], peakMemoryGB: result!["peakMemoryGB"],
  msEach: result!["msEach"],
};
writeFileSync(join(out, "result.json"), JSON.stringify(summary, null, 2));
const { msEach: _each, ...brief } = summary;
process.stdout.write(`${JSON.stringify(brief)}\n`);
