import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { hashBytes } from "@core/hash.ts";
import { defineProvider } from "@core/provider.ts";
import { runCommand, runOrThrow } from "@core/sidecar.ts";
import { thumbs } from "@shared/cinemagraph.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { compositeArgs, compositeFrames, lightOf, loopJob, loopKey, sourceToOutput } from "@shared/subject-composite.ts";
import { assetPath, type SubjectAsset, subjectsReady } from "@shared/subject-library.ts";
import { lastWords, peakGB } from "@shared/time-l.ts";
import { VideoOut } from "@stages/video/schema.ts";

/**
 * A shot's animal, in 3D (ADR 0033): the same model in every shot, moving, over a picture
 * that shows only the place. Headless Blender (GPL, a separate program: job file in, PNG
 * frames out) renders one short loop of the asset; ffmpeg lays it over the plate. The
 * frames are cached by content across films. A shot with no subject is passed on down the chain.
 */
const SCRIPT = resolve("sidecars/blender_scene.py");
const cacheDir = () => resolve(process.env["AVS_BLENDER_CACHE"] ?? ".cache/blender");

interface Loop { readonly dir: string; readonly cost: { readonly msPerFrame?: number; readonly peakMemoryGB?: number } }

/** The loop's frames: from the cache, or rendered into a side folder and renamed in, so a killed render never looks finished. */
async function render(blender: string, asset: SubjectAsset, l: { action: string; camera: string; light: string; frames: number; size: number; grounded: boolean }, signal: AbortSignal): Promise<Loop> {
  const file = assetPath(asset);
  const loop = { ...l, scale: asset.scale, yaw: asset.yaw, colours: asset.colours };
  const key = loopKey({ ...loop, blender, script: hashBytes(await readFile(SCRIPT)), assetHash: file.startsWith("builtin:") ? file : hashBytes(await readFile(file)) });
  const dir = join(cacheDir(), key);
  if (existsSync(dir)) return { dir, cost: {} };
  await mkdir(cacheDir(), { recursive: true });
  const outDir = await mkdtemp(join(cacheDir(), "making-"));
  try {
    const job = join(outDir, "job.json");
    await writeFile(job, JSON.stringify(loopJob({ ...loop, file, outDir })));
    const t0 = performance.now();
    const r = await runCommand("/usr/bin/time", ["-l", blender, "-b", "--factory-startup", "--disable-autoexec",
      "--python-exit-code", "1", "--python", SCRIPT, "--", job], { signal });
    const took = performance.now() - t0;
    const made = (await readdir(outDir)).filter((f) => f.endsWith(".png")).length;
    if (r.code !== 0 || made !== l.frames) throw new Error(`Blender exited ${r.code} with ${made} of ${l.frames} frames: ${lastWords(r.stderr)}`);
    await rename(outDir, dir);
    const peak = peakGB(r.stderr);
    return { dir, cost: { msPerFrame: Math.round((took / l.frames) * 10) / 10, ...(peak === undefined || peak <= 0 ? {} : { peakMemoryGB: peak }) } };
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

export default defineProvider<"video", { fps: number; size: number }>({
  meta: {
    id: "blender/subject-loop", stage: "video", backend: "blender",
    ramGB: 2, heavy: true, costPerUnit: 0, quality: 0.6, version: "1.0.0",
  },
  params: z.strictObject({
    fps: z.number().int().min(12).max(60).default(30),
    /** The square the subject is rendered in; at most 80 % of a 1080 frame's width is ever shown. */
    size: z.number().int().min(64).max(2048).default(864),
  }),
  /** The library and the script decide the picture as much as the params do. */
  identity: () => { const r = subjectsReady(); return { library: r.ok ? r.hash : "none", script: existsSync(SCRIPT) ? hashBytes(readFileSync(SCRIPT)) : "none" }; },
  isAvailable: async () => { const r = subjectsReady(); return r.ok ? { ok: true } : { ok: false, reason: r.reason }; },

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const ready = subjectsReady();
    if (!ready.ok) throw new Error(ready.reason);
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const u of units) {
      const pick = u.input.subject;
      const asset = ready.assets.find((a) => a.id === pick?.asset);
      const clip = pick === undefined ? undefined : asset?.clips[pick.action];
      if (pick === undefined || asset === undefined || clip === undefined) {
        yield { unitId: u.unitId, ok: false, declined: true, error: pick === undefined ? "no 3D subject in this shot" : `the library has no ${pick.asset} that can ${pick.action}` };
        continue;
      }
      try {
        const out = ctx.artifactPath("video", u.unitId, u.inputHash, "mp4");
        await mkdir(dirname(out), { recursive: true });
        const [still] = await thumbs(ffmpeg, u.input.imagePath, `${out}.rgb`, 1);
        const frames = sourceToOutput(clip.frames, params.fps);
        const light = lightOf(still ?? new Uint8Array());
        ctx.report("video", `${u.unitId}: ${pick.asset} ${pick.action}, ${pick.camera}, ${light}`);
        const loop = await render(ready.blender, asset, { action: clip.action, camera: pick.camera, light, frames, size: params.size, grounded: clip.grounded }, ctx.signal);
        ctx.report("video", `${u.unitId}: ${frames} frames ${loop.cost.msPerFrame === undefined ? "reused" : `at ${loop.cost.msPerFrame} ms each`}`);
        const shot = { frames, fps: params.fps, durationMs: u.input.durationMs };
        await runOrThrow(ffmpeg, compositeArgs({ ...shot, plate: u.input.imagePath, framesDir: loop.dir, out, pick,
          width: u.input.width, height: u.input.height, grounded: clip.grounded }), { signal: ctx.signal });
        yield { unitId: u.unitId, ok: true, paths: [out], out: VideoOut.parse({ clipPath: out,
          durationMs: Math.round((compositeFrames({ ...shot, travel: pick.travel }) / params.fps) * 1000), ...loop.cost }) };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});
