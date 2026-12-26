import { access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runCommand } from "@core/sidecar.ts";
import { CLIP_FPS, CLIP_FRAMES, CLIP_MAX_FRAMES, SLOW_AFTER_MS } from "@shared/animate.ts";
import { clipVerdict, makeLoop } from "@shared/cinemagraph.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { VideoOut } from "@stages/video/schema.ts";

/**
 * Image-to-video (ADR 0027, settings ADR 0029): Wan2.2-TI2V-5B from pre-quantized GGUF —
 * `QuantStack/Wan2.2-TI2V-5B-GGUF` Q4_K_M (Apache-2.0, 57437632dd) and
 * `city96/umt5-xxl-encoder-gguf` Q4_K_M (Apache-2.0, b535255bee) — with the tiny
 * `taew2_2` encoder/decoder (madebyollin/taehv, MIT, 9055eee) in place of the full Wan2.2
 * VAE, run by `leejet/stable-diffusion.cpp` (MIT, release master-1233-571e42f, installed by
 * `scripts/build-sdcpp.sh`; weights by `scripts/fetch-wan-gguf.sh`). The beat's still is the
 * first frame; the prompt describes the picture and asks for a locked camera. ffmpeg makes
 * the ~2 s clip a seamless loop (`cinemagraph.ts`, ADR 0030), slowed 2x for a long shot;
 * compose repeats it across the shot and draws the shot's camera move on it.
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
    tae: join(d, "taew2_2.safetensors"),
    t5: join(d, "umt5", "umt5-xxl-encoder-Q4_K_M.gguf"),
  };
};

/**
 * 480p in the canvas's orientation (ADR 0029: 720p was > 9 min a step on this M4); compose
 * scales it up. ponytail: square is unmeasured — 640x640 keeps about the same pixel count.
 */
const modelSize = (w: number, h: number) => (w > h ? [832, 480] : w < h ? [480, 832] : [640, 640]) as [number, number];

/**
 * Wan's own negative prompt (the model card's and sd.cpp's docs/models/wan.md example), plus
 * "new objects appear in the frame": said in the positive prompt, it names what it forbids.
 */
const WAN_NEGATIVE = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走，画面中出现新物体";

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

/** The owner-approved settings (ADR 0029), measured faithful on this M4: 442 s a clip, 5.0 GB. */
const Params = z.strictObject({
  frames: z.number().int().min(5).max(CLIP_MAX_FRAMES).refine((n) => n % 4 === 1, "frames must be 4n+1").default(CLIP_FRAMES),
  fps: z.number().positive().default(CLIP_FPS),
  steps: z.number().int().positive().default(10),
  /** sd.cpp's documented TI2V-5B image-to-video settings (docs/models/wan.md). */
  cfgScale: z.number().positive().default(6),
  flowShift: z.number().positive().default(3),
  /** `<cfg>x<steps>` runs: CFG 6 for 4 steps, then 1 — a single pass — for the last 6. */
  guidanceSchedule: z.string().regex(/^\d+(\.\d+)?x\d+(\+\d+(\.\d+)?x\d+)*$/u).default("6x4+1x6"),
  /** sd.cpp's step cache (docs/guides/caching.md): skipped 4 of 10 steps, measured. */
  cacheMode: z.enum(["none", "easycache", "ucache", "dbcache", "taylorseer", "cache-dit", "spectrum"]).default("easycache"),
  /** `auto`, not docs' `off,diffusion=on` (small-VRAM GPUs): that was 4x slower here. */
  flashAttn: z.string().min(1).default("auto"),
  /** Appended verbatim. */
  extraArgs: z.array(z.string()).default([]),
});

export default defineProvider<"video", z.infer<typeof Params>>({
  meta: {
    id: "sdcpp/wan2.2-ti2v-5b-q4", stage: "video", backend: "sdcpp",
    // Measured peak footprint 5.0 GB (docs/experiments.md i2v row 14), plus headroom.
    // 2.4.0: the clip check counts gentle motion and sees a colour change (ADR 0031 addendum).
    // 2.3.0: loop from frame 5, colour matched to the kept frames; a clip that barely moved
    // or turned into another picture is passed on (quality plan 2). 2.2.0: a seamless loop
    // and a locked-camera prompt, not forward-and-back (ADR 0030).
    ramGB: 6, heavy: true, costPerUnit: 0, quality: 0.7, version: "2.5.0",
  },
  params: Params,
  // Every missing piece at once, so `avs doctor` lists them all.
  async isAvailable() {
    const why = [];
    if (!(await exists(bin()))) why.push(`no sd-cli at ${bin()} — run scripts/build-sdcpp.sh, or set AVS_SDCPP_BIN`);
    const missing = [];
    for (const f of Object.values(files())) if (!(await exists(f))) missing.push(f);
    if (missing.length > 0) why.push(`missing ${missing.join(", ")} — run scripts/fetch-wan-gguf.sh, or set AVS_WAN_GGUF_DIR`);
    return why.length === 0 ? { ok: true } : { ok: false, reason: why.join("; ") };
  },

  // One clip at a time, yielded as it lands (ADR 0004): a kill costs one clip, not the batch.
  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const { path: ffmpeg } = await resolveFfmpeg();
    const { model, tae, t5 } = files();
    for (const u of units) {
      const [width, height] = modelSize(u.input.width, u.input.height);
      const rawPath = ctx.artifactPath("video", u.unitId, u.inputHash, "raw.avi");
      const outPath = ctx.artifactPath("video", u.unitId, u.inputHash, "mp4");
      ctx.report("video", `${u.unitId}: ${params.frames} frames at ${width}x${height}`);
      const t0 = performance.now();
      const gen = await runCommand("/usr/bin/time", ["-l", bin(),
        "-M", "vid_gen", "--diffusion-model", model, "--tae", tae, "--t5xxl", t5,
        "-i", u.input.imagePath, "-p", u.input.prompt, "-n", WAN_NEGATIVE,
        "--sampling-method", "euler", "--steps", String(params.steps), "--flow-shift", String(params.flowShift),
        "--cfg-scale", String(params.cfgScale), "--extra-sample-args", `guidance_schedule=${params.guidanceSchedule}`,
        ...(params.cacheMode === "none" ? [] : ["--cache-mode", params.cacheMode]), "--flash-attn", params.flashAttn,
        "-W", String(width), "-H", String(height), "--video-frames", String(params.frames), "--fps", String(params.fps),
        "--seed", String(u.seed), ...params.extraArgs, "-o", rawPath,
      ], { signal: ctx.signal });
      const took = performance.now() - t0;
      if (gen.code !== 0) {
        yield { unitId: u.unitId, ok: false, error: `sd-cli exited ${gen.code}: ${lastWords(gen.stderr)}` };
        continue;
      }
      let loop: Awaited<ReturnType<typeof makeLoop>>;
      try {
        loop = await makeLoop(ffmpeg, { raw: rawPath, still: u.input.imagePath, out: outPath, frames: params.frames, fps: params.fps,
          slow: u.input.durationMs > SLOW_AFTER_MS, signal: ctx.signal });
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: `ffmpeg loop failed: ${String(err)}` };
        continue;
      }
      // A clip that barely moved is a still that is softer than the still; one that turned into
      // another picture, or another colour, is a morph. Either way the shot keeps its still and its camera move:
      // declined, the chain's `none` ships without it — a note, not an error.
      const why = clipVerdict(loop);
      if (why !== undefined) {
        ctx.report("video", `${u.unitId}: ${why} — still + camera move`);
        yield { unitId: u.unitId, ok: false, declined: true, error: `${why} — still + camera move` };
        continue;
      }
      if (loop.glitches.length > 0) ctx.report("video", `${u.unitId}: softened a pop after frame ${loop.glitches.join(", ")}`);
      ctx.report("video", `${u.unitId}: ${params.frames} frames in ${Math.round(took / 1000)}s`);
      const peak = peakGB(gen.stderr);
      const out = VideoOut.parse({
        clipPath: outPath, durationMs: loop.durationMs,
        msPerFrame: Math.round((took / params.frames) * 10) / 10,
        ...(peak === undefined || peak <= 0 ? {} : { peakMemoryGB: peak }),
      });
      yield { unitId: u.unitId, ok: true, paths: [out.clipPath], out };
    }
  },
});
