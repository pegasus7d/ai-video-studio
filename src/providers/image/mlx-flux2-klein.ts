import { access, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import "@stages/image/schema.ts";

/**
 * FLUX.2-klein via mflux. THE heavy model of the pipeline — at ~9s an image, a 15-minute
 * video is ~180 images and ~27 minutes of wall clock. One spawn per batch is doing the
 * most work here: a reload per image would add 6-10s each plus thermal churn (ADR 0002).
 */
const PYTHON = process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/mlx_image.py");

export default defineProvider<"image", {
  variant: string; modelPath: string; steps: number; smallTextEncoder: boolean;
  referenceDir: string; imageStrength: number;
}>({
  meta: {
    id: "mlx/flux2-klein", stage: "image", backend: "mlx",
    // MEASURED, not guessed: mlx.get_peak_memory() reports 4.9 GB at 960x544 and
    // 6.03 GB at 1920x1088, which is the production case. RSS is useless here — MLX
    // allocates through unified memory and `ps` showed anything from 0.06 to 3.18 GB
    // during the same generation. The sidecar reports peakMemoryGB on every unit, so
    // this number can be checked rather than trusted.
    // heavy: true — on 16 GB this is the model that must be alone, which is the whole
    // reason the Governor exists.
    ramGB: 6.5, heavy: true, costPerUnit: 0, quality: 0.85, version: "1.3.0",
  },
  params: z.strictObject({
    variant: z.enum(["flux2_klein_4b", "flux2_klein_9b"]).default("flux2_klein_4b"),
    /** Pre-quantized mflux build. Upstream FLUX.2-klein-4B is 23.7 GB (every precision
     *  bundled); this is 4.6 GB and is the only part that is ever loaded. */
    modelPath: z.string().default("mflux-community/flux2-klein-4b-mflux-q4"),
    steps: z.number().int().positive().default(4),
    /** Off: it downloads a separate adapter model the q4 repo does not ship. */
    smallTextEncoder: z.boolean().default(false),
    /**
     * Folder of reference stills, sorted by name, one per beat (cycled). With it the
     * model works img2img: the reference supplies the subject, the prompt the
     * treatment. Without it, plain text-to-image.
     */
    referenceDir: z.string().default(""),
    /** 0 keeps the reference almost unchanged; 1 ignores it. */
    imageStrength: z.number().min(0).max(1).default(0.55),
  }),
  weights: (params) => [params.modelPath],
  async isAvailable() {
    try {
      await access(PYTHON);
      await access(SCRIPT);
      return { ok: true };
    } catch {
      return { ok: false, reason: "sidecar venv missing — run `bun run sidecar:install`" };
    }
  },
  async *run(units, params, ctx) {
    if (units.length === 0) return;

    const references = params.referenceDir === ""
      ? []
      : (await readdir(resolve(params.referenceDir)).catch(() => []))
          .filter((f) => /\.(png|jpe?g|webp|avif)$/iu.test(f))
          .sort()
          .map((f) => join(resolve(params.referenceDir), f));
    if (params.referenceDir !== "" && references.length === 0) {
      ctx.report("-", `no reference images in ${params.referenceDir}; falling back to text-to-image`);
    }

    const jobs = units.map((unit, i) => ({
      unitId: unit.unitId,
      ...(references.length === 0
        ? {}
        : {
            referencePath: references[i % references.length],
            imageStrength: params.imageStrength,
          }),
      prompt: unit.input.prompt,
      width: unit.input.width,
      height: unit.input.height,
      seed: unit.seed,
      steps: params.steps,
      outPath: ctx.artifactPath("image", unit.unitId, unit.inputHash, "png"),
    }));

    const events = streamJsonl(PYTHON, ["-I", SCRIPT], jobs, {
      env: {
        AVS_IMAGE_VARIANT: params.variant,
        AVS_IMAGE_MODEL_PATH: params.modelPath,
        AVS_IMAGE_SMALL_TEXT_ENCODER: params.smallTextEncoder ? "1" : "0",
      },
      signal: ctx.signal,
      onLog: (line) => ctx.report("image", line),
    });

    for await (const event of events) {
      if (event.type === "fatal") throw new Error(`mlx/flux2-klein failed to load: ${event.error}`);
      if (event.type !== "result") continue;

      if (!event.ok) {
        yield { unitId: event.unitId, ok: false, error: event.error };
        continue;
      }
      const imagePath = String(event["imagePath"]);
      yield {
        unitId: event.unitId, ok: true, paths: [imagePath],
        out: { imagePath, width: Number(event["width"]), height: Number(event["height"]) },
      };
    }
  },
});
