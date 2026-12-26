import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { hashBytes, hashJson } from "@core/hash.ts";
import { defineProvider } from "@core/provider.ts";
import { runCommand, runOrThrow } from "@core/sidecar.ts";
import { blenderFrames } from "@shared/blender-frames.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { lastWords, peakGB } from "@shared/time-l.ts";
import { actFrames, kitReady, REPAINT_FPS, windowsOf, worldJob } from "@shared/world-kit.ts";
import { VideoOut } from "@stages/video/schema.ts";

/**
 * The repaint (ADR 0039): Blender draws a kit shot's depth (ADR 0038) and Wan2.1 VACE 1.3B
 * paints over it in the look of the shot's still, so layout, camera and motion are Blender's and
 * the feathers are the model's. Four steps without CFG, by the Self-Forcing LoRA; sd.cpp runs
 * `sidecars/vace_window.dgl` once a window of 33 frames, each later window starting on the last
 * frame of the one before. ffmpeg joins them and enlarges to the canvas (lanczos, for now).
 * Weights: `scripts/fetch-vace.sh`. A shot that is not from the kit is passed on down the chain.
 */
const WORLD = resolve("sidecars/blender_world.py");
const PAINT = resolve("sidecars/vace_window.dgl");
const SCRIPTS = [WORLD, resolve("sidecars/blender_moves.py"), PAINT];
const bin = () => resolve(process.env["AVS_SDCPP_BIN"] ?? "vendor/stable-diffusion.cpp/build/bin/sd-cli");
const weights = () => {
  const d = resolve(process.env["AVS_VACE_DIR"] ?? "models/wan2.1-vace-1.3b-gguf");
  return {
    model_path: join(d, "wan2.1_vace_1.3B_fp16.safetensors"),
    tae_path: join(d, "taew2_1.safetensors"),
    lora_path: join(d, "loras/self_forcing_dmd_1_3B_r32.safetensors"),
  };
};
const encoder = () => join(resolve(process.env["AVS_WAN_GGUF_DIR"] ?? "models/wan2.2-ti2v-5b-gguf"), "umt5/umt5-xxl-encoder-Q4_K_M.gguf");

/** Measured: sharp at 384x672, and the subject smears at 320x560. ponytail: square is unmeasured. */
const modelSize = (w: number, h: number): [number, number] => (w > h ? [672, 384] : w < h ? [384, 672] : [512, 512]);
const scriptsHash = () => hashJson(SCRIPTS.map((s) => (existsSync(s) ? hashBytes(readFileSync(s)) : "none")));

export default defineProvider<"video", { maxFrames: number; steps: number }>({
  meta: {
    id: "sdcpp/wan2.1-vace-1.3b-repaint", stage: "video", backend: "sdcpp",
    ramGB: 10, heavy: true, costPerUnit: 0, quality: 0.8, version: "1.1.0",
  },
  params: z.strictObject({
    /** The most of an act that is painted, at 16 fps: 65 is two windows. */
    maxFrames: z.number().int().min(5).refine((n) => n % 4 === 1, "frames must be 4n+1").default(65),
    /** The LoRA was distilled for four. */
    steps: z.number().int().positive().default(4),
  }),
  /** The kit and the scripts decide the picture as much as the params do. */
  identity: () => { const r = kitReady(); return { kit: r.ok ? r.kit.hash : "none", scripts: scriptsHash() }; },
  async isAvailable() {
    const kit = kitReady();
    const missing = Object.values(weights()).filter((f) => !existsSync(f));
    const why = [
      ...(kit.ok ? [] : [kit.reason]),
      ...(existsSync(bin()) ? [] : [`no sd-cli at ${bin()} — run scripts/build-sdcpp.sh, or set AVS_SDCPP_BIN`]),
      ...(missing.length === 0 ? [] : [`missing ${missing.join(", ")} — run scripts/fetch-vace.sh, or set AVS_VACE_DIR`]),
      ...(existsSync(encoder()) ? [] : [`missing ${encoder()} — run scripts/fetch-wan-gguf.sh, or set AVS_WAN_GGUF_DIR`]),
    ];
    return why.length === 0 ? { ok: true } : { ok: false, reason: why.join("; ") };
  },

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const ready = kitReady();
    if (!ready.ok) throw new Error(ready.reason);
    const { kit, blender } = ready;
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const u of units) {
      const { world, imagePath, prompt, durationMs } = u.input;
      const shot = world === undefined ? undefined : kit.shots[world];
      if (world === undefined || shot === undefined) {
        yield { unitId: u.unitId, ok: false, declined: true, error: world === undefined ? "not a shot to repaint" : `the kit has no shot ${world}` };
        continue;
      }
      try {
        const file = (ext: string) => ctx.artifactPath("video", u.unitId, u.inputHash, ext);
        await mkdir(dirname(file("mp4")), { recursive: true });
        const [width, height] = modelSize(u.input.width, u.input.height);
        const frames = actFrames(shot.seconds, durationMs, params.maxFrames);
        for (const c of kit.credits[world] ?? []) ctx.report("video", `${u.unitId}: this film must credit ${c}`);
        const job = worldJob(kit, world, { width, height, frames });
        const depth = await blenderFrames({ blender, script: WORLD, key: hashJson({ job, blender, scripts: scriptsHash() }),
          frames, within: "depth", job: (outDir) => ({ ...job, outDir }), signal: ctx.signal });
        const windows = windowsOf(frames);
        ctx.report("video", `${u.unitId}: ${world}, ${frames} frames of depth ${depth.cost.msPerFrame === undefined ? "reused" : "drawn"}; painting at ${width}x${height} in ${windows.length} window${windows.length === 1 ? "" : "s"}`);

        const painted: string[] = [];
        const peaks: number[] = [];
        const carried = file("carried.png");
        const t0 = performance.now();
        for (const [i, w] of windows.entries()) {
          const out = file(`${i}.avi`);
          const args = { ...weights(), text_path: encoder(), reference_path: imagePath, depth_dir: join(depth.dir, "depth"),
            carried_path: carried, keep: i > 0, output_path: out, prompt, seed: u.seed, width, height, ...w, fps: REPAINT_FPS, steps: params.steps };
          const r = await runCommand("/usr/bin/time", ["-l", bin(), "-M", "dgl", "--script", PAINT,
            ...Object.entries(args).flatMap(([k, v]) => ["--dgl-arg", `${k}=${v}`])], { signal: ctx.signal });
          if (r.code !== 0) throw new Error(`sd-cli exited ${r.code}: ${lastWords(r.stderr)}`);
          peaks.push(peakGB(r.stderr) ?? 0);
          painted.push(out);
          if (i < windows.length - 1) await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", out, "-vf", `select=eq(n\\,${w.frames - 1})`, "-frames:v", "1", carried], { signal: ctx.signal });
          ctx.report("video", `${u.unitId}: window ${i + 1} of ${windows.length} in ${Math.round((performance.now() - t0) / 1000)}s`);
        }
        const took = performance.now() - t0;
        // The shared frame is shown once. The last one is held to the end of the shot: compose repeats a clip that is shorter.
        const joined = painted.map((_p, i) => `[${i}:v]${i === 0 ? "" : "trim=start_frame=1,"}setpts=PTS-STARTPTS[w${i}];`).join("") +
          `${painted.map((_p, i) => `[w${i}]`).join("")}concat=n=${painted.length}[c];` +
          `[c]scale=${u.input.width}:${u.input.height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${u.input.width}:${u.input.height},setsar=1,tpad=stop=-1:stop_mode=clone[v]`;
        await runOrThrow(ffmpeg, ["-v", "error", "-y", ...painted.flatMap((p) => ["-i", p]), "-filter_complex", joined, "-map", "[v]",
          "-t", String(durationMs / 1000), "-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", file("mp4")], { signal: ctx.signal });
        const peak = Math.max(...peaks);
        yield { unitId: u.unitId, ok: true, paths: [file("mp4")], out: VideoOut.parse({ clipPath: file("mp4"), durationMs,
          msPerFrame: Math.round((took / frames) * 10) / 10, ...(peak > 0 ? { peakMemoryGB: peak } : {}) }) };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});
