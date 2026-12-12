import { resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import { SLOW_AFTER_MS } from "@shared/animate.ts";
import { loopArgs, loopFrames } from "@shared/cinemagraph.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { canImport } from "@shared/track-sidecar.ts";
import { VideoOut } from "@stages/video/schema.ts";

/**
 * Image-to-video (ADR 0027): Wan2.2-TI2V-5B (weights Apache-2.0, `Wan-AI/Wan2.2-TI2V-5B`,
 * revision 921dbaf) on MLX through `Blaizzy/mlx-video` (MIT, pinned 87db56a in
 * requirements). The beat's still is the first frame; the prompt is its image prompt plus
 * the locked-camera suffix. ffmpeg makes the model's clip (121 frames at 24 fps, about 5 s) a
 * seamless loop, slowed 2x for a long shot (ADR 0030); compose repeats it across the shot.
 * ponytail: no pop detection or colour match here (the sd.cpp provider has both) — this
 * provider is in no profile; port `makeLoop` when one routes it.
 *
 * A missing install, a missing converted model, a refused lease or a failed unit all
 * leave the unit unmade, and the beat keeps its still and its camera move.
 */
const python = (): string => process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/i2v_wan.py");

/** The model's 720p sizes (multiples of 32): its own pixels, in the canvas's orientation. */
const modelSize = (w: number, h: number) => (w > h ? [1280, 704] : w < h ? [704, 1280] : [960, 960]) as [number, number];

export default defineProvider<"video", {
  modelDir: string; repo: string; revision: string; frames: number; fps: number; steps?: number | undefined; guideScale?: number | undefined;
}>({
  meta: {
    id: "mlx/wan2.2-ti2v-5b", stage: "video", backend: "mlx",
    // ponytail: the Governor's budget (16 GB total, 5 reserved) — needs the 4-bit conversion.
    // The sidecar reports peakMemoryGB per clip; the `i2v` batch eval replaces this with this M4's.
    // 1.2.0: the loop starts at frame 5 (ADR 0031). 1.1.0: a seamless loop, not forward-and-back (ADR 0030).
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.7, version: "1.2.0",
  },
  params: z.strictObject({
    /** Converted by `python -m mlx_video.models.wan_2.convert ... --quantize --bits 4` (docs/08-running.md). */
    modelDir: z.string().default("models/wan2.2-ti2v-5b-mlx-q4"),
    repo: z.string().default("Wan-AI/Wan2.2-TI2V-5B"),
    /** Pinned: the revision whose licence was read (Apache-2.0) — a moved `main` is a new licence read. */
    revision: z.string().default("921dbaf3f1674a56f47e83fb80a34bac8a8f203e"),
    frames: z.number().int().min(5).max(241).refine((n) => n % 4 === 1, "frames must be 4n+1").default(121),
    fps: z.number().positive().default(24),
    /** Unset: the model's own defaults. Fewer steps is the first knob if a clip is too slow. */
    steps: z.number().int().positive().optional(),
    guideScale: z.number().positive().optional(),
  }),
  weights: (params) => [params.repo],
  isAvailable: async () => canImport(["mlx_video"]),

  async *run(units, params, ctx) {
    if (units.length === 0) return;
    // A missing converted model is the sidecar's `fatal`, and so the chain's fallback.
    const modelDir = resolve(params.modelDir);
    const { path: ffmpeg } = await resolveFfmpeg();
    const targets = new Map<string, number>();
    const jobs = units.map((u) => {
      const [width, height] = modelSize(u.input.width, u.input.height);
      const rawPath = ctx.artifactPath("video", u.unitId, u.inputHash, "raw.mp4");
      const outPath = ctx.artifactPath("video", u.unitId, u.inputHash, "mp4");
      const slow = u.input.durationMs > SLOW_AFTER_MS;
      targets.set(u.unitId, Math.round((loopFrames(params.frames, slow) / params.fps) * 1000));
      return {
        unitId: u.unitId, imagePath: u.input.imagePath, prompt: u.input.prompt, seed: u.seed,
        width, height, frames: params.frames, fps: params.fps,
        ...(params.steps === undefined ? {} : { steps: params.steps }),
        ...(params.guideScale === undefined ? {} : { guideScale: params.guideScale }),
        rawPath, outPath, ffmpeg,
        fill: loopArgs({ src: rawPath, out: outPath, frames: params.frames, fps: params.fps, glitches: [], slow }),
      };
    });

    const events = streamJsonl(python(), ["-I", SCRIPT], jobs, {
      env: { AVS_WAN_MODEL_DIR: modelDir },
      signal: ctx.signal, onLog: (line) => ctx.report("video", line),
    });
    const answered = new Set<string>();
    for await (const e of events) {
      // Not thrown: a model that will not load costs its clips, and each beat keeps its still.
      if (e.type === "fatal") {
        for (const u of units) if (!answered.has(u.unitId)) yield { unitId: u.unitId, ok: false, error: `mlx/wan2.2-ti2v-5b failed to load: ${e.error}` };
        return;
      }
      if (e.type !== "result") continue;
      answered.add(e.unitId);
      if (!e.ok) { yield { unitId: e.unitId, ok: false, error: e.error }; continue; }
      try {
        const out = VideoOut.parse({
          clipPath: e["clipPath"], durationMs: targets.get(e.unitId),
          msPerFrame: e["msPerFrame"], peakMemoryGB: e["peakMemoryGB"],
        });
        yield { unitId: e.unitId, ok: true, paths: [out.clipPath], out };
      } catch (err) {
        yield { unitId: e.unitId, ok: false, error: String(err) };
      }
    }
  },
});
