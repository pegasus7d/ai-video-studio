import { access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runCommand } from "@core/sidecar.ts";
import { fillArgs } from "@shared/animate.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { VideoOut } from "@stages/video/schema.ts";

/**
 * Image-to-video (ADR 0027, amended): Wan2.2-TI2V-5B from pre-quantized GGUF weights —
 * `QuantStack/Wan2.2-TI2V-5B-GGUF` Q4_K_M + its Wan2.2 VAE (Apache-2.0, 57437632dd) and
 * `city96/umt5-xxl-encoder-gguf` Q4_K_M (Apache-2.0, b535255bee) — run by
 * `leejet/stable-diffusion.cpp` (MIT, built with Metal at a pinned commit by
 * `scripts/build-sdcpp.sh`). The beat's still is the first frame; the prompt is its image
 * prompt plus a motion verb. The model's clip is filled to the shot by ffmpeg, exactly as
 * `mlx/wan2.2-ti2v-5b` does: trimmed, played forward and back, or that and the still held.
 *
 * No sidecar: one `sd-cli` call a clip. A missing binary or weight makes the provider
 * unavailable (the chain's `none`); a failed clip fails its unit; either way the beat
 * keeps its still and its camera move.
 */
const bin = () => resolve(process.env["AVS_SDCPP_BIN"] ?? "vendor/stable-diffusion.cpp/build/bin/sd-cli");
const weightDir = () => resolve(process.env["AVS_WAN_GGUF_DIR"] ?? "models/wan2.2-ti2v-5b-gguf");
const files = () => {
  const d = weightDir();
  return {
    model: join(d, "Wan2.2-TI2V-5B-Q4_K_M.gguf"),
    vae: join(d, "VAE", "Wan2.2_VAE.safetensors"),
    t5: join(d, "umt5", "umt5-xxl-encoder-Q4_K_M.gguf"),
  };
};

/** The model's 720p sizes (multiples of 32): its own pixels, in the canvas's orientation. */
const modelSize = (w: number, h: number) => (w > h ? [1280, 704] : w < h ? [704, 1280] : [960, 960]) as [number, number];

/** Wan's own negative prompt (the model card's and sd.cpp's docs/models/wan.md example). */
const WAN_NEGATIVE = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走";

const exists = (p: string) => access(p).then(() => true, () => false);

/**
 * sd-cli's own last words, without the `/usr/bin/time -l` block appended after them.
 * ponytail: /usr/bin/time -l is macOS's; this repo runs on one M4.
 */
function lastWords(stderr: string): string {
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
  const end = lines.findIndex((l) => /^[\d.]+ real\b/u.test(l));
  return lines.slice(0, end < 0 ? undefined : end).slice(-3).join(" | ") || "(no output)";
}

/** macOS `time -l`: "<bytes>  peak memory footprint" — counts Metal's unified memory, which RSS does not. */
const peakGB = (stderr: string) => {
  const m = /(\d+)\s+peak memory footprint/u.exec(stderr);
  return m === null ? undefined : Math.round((Number(m[1]) / 1e9) * 1000) / 1000;
};

export default defineProvider<"video", {
  frames: number; fps: number; steps?: number | undefined; cfgScale: number; flowShift: number; extraArgs: string[];
}>({
  meta: {
    id: "sdcpp/wan2.2-ti2v-5b-q4", stage: "video", backend: "sdcpp",
    // ponytail: unmeasured — ~3.4 GB model + ~3.6 GB encoder + VAE and activations at Q4_K_M.
    // `time -l` reports peakMemoryGB per clip; the `i2v` batch eval replaces this with this M4's.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.0.0",
  },
  params: z.strictObject({
    frames: z.number().int().min(5).max(241).refine((n) => n % 4 === 1, "frames must be 4n+1").default(121),
    fps: z.number().positive().default(24),
    /** Unset: sd-cli's own default. Fewer steps is the first knob if a clip is too slow. */
    steps: z.number().int().positive().optional(),
    /** sd.cpp's documented TI2V-5B image-to-video settings (docs/models/wan.md). */
    cfgScale: z.number().positive().default(6),
    flowShift: z.number().positive().default(3),
    /** Appended verbatim, e.g. `["--vae-tiling"]` if the decode does not fit. */
    extraArgs: z.array(z.string()).default([]),
  }),
  async isAvailable() {
    if (!(await exists(bin()))) return { ok: false, reason: `no sd-cli at ${bin()} — run scripts/build-sdcpp.sh, or set AVS_SDCPP_BIN` };
    for (const f of Object.values(files())) {
      if (!(await exists(f))) return { ok: false, reason: `missing weight ${f} — see docs/08-running.md, image-to-video` };
    }
    return { ok: true };
  },

  // One clip at a time, yielded as it lands (ADR 0004): a kill costs one clip, not the batch.
  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const { path: ffmpeg } = await resolveFfmpeg();
    const { model, vae, t5 } = files();
    const clipMs = Math.round((params.frames / params.fps) * 1000);
    for (const u of units) {
      const [width, height] = modelSize(u.input.width, u.input.height);
      const rawPath = ctx.artifactPath("video", u.unitId, u.inputHash, "raw.avi");
      const outPath = ctx.artifactPath("video", u.unitId, u.inputHash, "mp4");
      ctx.report("video", `${u.unitId}: ${params.frames} frames at ${width}x${height}`);
      const t0 = performance.now();
      const gen = await runCommand("/usr/bin/time", ["-l", bin(),
        "-M", "vid_gen", "--diffusion-model", model, "--vae", vae, "--t5xxl", t5,
        "-i", u.input.imagePath, "-p", u.input.prompt, "-n", WAN_NEGATIVE,
        "--cfg-scale", String(params.cfgScale), "--sampling-method", "euler", "--flow-shift", String(params.flowShift),
        "-W", String(width), "-H", String(height), "--video-frames", String(params.frames), "--fps", String(params.fps),
        "--seed", String(u.seed), ...(params.steps === undefined ? [] : ["--steps", String(params.steps)]),
        ...params.extraArgs, "-o", rawPath,
      ], { signal: ctx.signal });
      const took = performance.now() - t0;
      if (gen.code !== 0) {
        yield { unitId: u.unitId, ok: false, error: `sd-cli exited ${gen.code}: ${lastWords(gen.stderr)}` };
        continue;
      }
      const fill = await runCommand(ffmpeg, ["-hide_banner", "-loglevel", "error",
        ...fillArgs({ src: rawPath, out: outPath, clipMs, targetMs: u.input.durationMs })], { signal: ctx.signal });
      if (fill.code !== 0) {
        yield { unitId: u.unitId, ok: false, error: `ffmpeg fill exited ${fill.code}: ${fill.stderr.trim()}` };
        continue;
      }
      ctx.report("video", `${u.unitId}: ${params.frames} frames in ${Math.round(took / 1000)}s`);
      const peak = peakGB(gen.stderr);
      const out = VideoOut.parse({
        clipPath: outPath, durationMs: u.input.durationMs,
        msPerFrame: Math.round((took / params.frames) * 10) / 10,
        ...(peak === undefined || peak <= 0 ? {} : { peakMemoryGB: peak }),
      });
      yield { unitId: u.unitId, ok: true, paths: [out.clipPath], out };
    }
  },
});
