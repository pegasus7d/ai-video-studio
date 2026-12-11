import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runCommand, runOrThrow } from "@core/sidecar.ts";
import { runPipeline } from "@pipeline/run.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { filmDiff } from "@cli/film-diff.ts";
import { CLIPS, expectedFrame, frameOf, frameTimes, makeClips } from "./footage-clips.ts";

/**
 * Corpus `footage` through the real renderer (plan 07 §3.2, S6). Each clip is a
 * footage project rendered twice from scratch by `browser/hyperframes`; scored by
 * `avs diff` (frames byte-identical across the two), by reading each output frame's
 * colour back to the source frame it shows, and by where the 1 kHz tone (1.000 s in
 * the source) starts in the output. Then the §8 cost test: one 10 s 1080p clip at
 * scale 1 and 0.5 — seconds of render per second of film, and scratch bytes.
 *
 *   bun run scripts/experiments/footage.ts
 */
const root = join(process.cwd(), "artifacts", "footage-corpus");
const { path: ffmpeg } = await resolveFfmpeg();
const notes: string[] = [];

async function render(name: string, clip: string, canvas: { width: number; height: number; fps: number }, scale: number, take: number) {
  const dir = join(root, "runs", `${name}-${scale}-${take}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "fixture", "video"), { recursive: true });
  copyFileSync(clip, join(dir, "fixture", "video", `${name}.mp4`));
  const profile = await loadProfile("profiles/footage.yaml");
  profile.providers["browser/hyperframes"] = { ...profile.providers["browser/hyperframes"], scale };
  const format = { ...(await loadFormat("formats/demo.yaml")), canvas };
  const started = Date.now();
  const result = await runPipeline({
    db: createDb(join(dir, "manifest.db")), profile, format, projectId: name, runId: `run_${take}`,
    workDir: join(dir, "work"), artifactsDir: join(dir, "artifacts"), seed: 0, topic: "", targetMinutes: 1,
    fixtureDir: join(dir, "fixture"),
    onEvent: (e) => { if (e.kind === "stage:note" && e.message.startsWith("footage:")) notes.push(`${name} ${e.message}`); },
  });
  if (result.failed.length > 0) throw new Error(`${name}: ${JSON.stringify(result.failed)}`);
  const out = (result.artifacts.get("render")?.[0]?.out as { videoPath: string; durationMs: number });
  const scratch = Number((await runCommand("du", ["-sk", join(dir, "work", "frames")])).stdout.split("\t")[0]) * 1024;
  return { path: out.videoPath, filmS: out.durationMs / 1000, wallS: (Date.now() - started) / 1000, scratch };
}

/** The source frame each output frame shows, from its centre colour. */
async function shown(path: string): Promise<number[]> {
  const proc = Bun.spawn([ffmpeg, "-hide_banner", "-loglevel", "error", "-i", path, "-vf", "scale=16:9:flags=neighbor",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdout: "pipe" });
  const raw = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  const per = 16 * 9 * 3;
  const at = (4 * 16 + 8) * 3;
  return Array.from({ length: raw.length / per }, (_, n) => frameOf(raw[n * per + at]!, raw[n * per + at + 1]!, raw[n * per + at + 2]!));
}

async function toneAt(path: string): Promise<number | undefined> {
  const res = await runCommand(ffmpeg, ["-hide_banner", "-i", path, "-af", "silencedetect=n=-30dB:d=0.1", "-f", "null", "-"]);
  const m = /silence_end: ([\d.]+)/u.exec(res.stderr);
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

const FPS = 30;
const canvas = { width: 640, height: 360, fps: FPS };
const paths = await makeClips(root);
let allIdentical = 0, allFrames = 0, allRight = 0, worstOff = 0, worstAudio = 0;
for (const [i, c] of CLIPS.entries()) {
  const clip = paths[i]!;
  const a = await render(c.name, clip, canvas, 1, 1);
  const b = await render(c.name, clip, canvas, 1, 2);
  const d = await filmDiff(a.path, b.path);
  const times = await frameTimes(clip);
  const lastFrameEnd = (times.at(-1) ?? 0) + 1 / c.fps;
  const got = (await shown(a.path)).filter((_, n) => n / FPS < lastFrameEnd - 1e-6);
  const offs = got.map((f, n) => f - expectedFrame(times, n / FPS));
  const right = offs.filter((o) => o === 0).length;
  const worst = Math.max(...offs.map(Math.abs));
  // Against the SOURCE's own onset, so the encoder's priming in the clip is not counted.
  const tone = await toneAt(a.path);
  const source = await toneAt(clip);
  const audioFrames = tone === undefined || source === undefined ? Number.NaN : (tone - source) * FPS;
  allIdentical += d.identical; allFrames += Math.min(...d.frames); allRight += right;
  worstOff = Math.max(worstOff, worst); worstAudio = Math.max(worstAudio, Math.abs(audioFrames));
  console.log(`${c.name.padEnd(8)} identical ${d.identical}/${Math.min(...d.frames)}  right frame ${right}/${got.length}` +
    `  worst off ${worst}  tone at ${tone?.toFixed(3)} s, source ${source?.toFixed(3)} s (${audioFrames.toFixed(2)} frames)  ${(a.wallS / a.filmS).toFixed(2)} s/s`);
}
console.log(`ALL identical ${allIdentical}/${allFrames}  right ${allRight}  worst frame off ${worstOff}  worst audio ${worstAudio.toFixed(2)} frames`);

const hd = join(root, "hd.mp4");
await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30:d=10",
  "-f", "lavfi", "-i", "sine=d=10", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", hd]);
for (const scale of [1, 0.5]) {
  const r = await render("hd", hd, { width: 1920, height: 1080, fps: 30 }, scale, 1);
  console.log(`hd 10 s 1080p scale ${scale}: ${(r.wallS / r.filmS).toFixed(2)} s/s, scratch ${(r.scratch / 1e6).toFixed(0)} MB`);
}
console.log(notes.join("\n"));
