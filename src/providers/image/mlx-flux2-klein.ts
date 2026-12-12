import { access, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { streamJsonl } from "@core/sidecar.ts";
import type { ImageOut } from "@stages/image/schema.ts";
import { ocrWords } from "@shared/ocr.ts";
import { noText, PHOTO, textIn, verifyNoText } from "@shared/no-text.ts";

/**
 * FLUX.2-klein via mflux. THE heavy model of the pipeline — at ~9s an image, a 15-minute
 * video is ~180 images and ~27 minutes of wall clock. One spawn per batch is doing the
 * most work here: a reload per image would add 6-10s each plus thermal churn (ADR 0002).
 */
/** Read per call, so a test can point it at a fake sidecar whatever imported this first. */
const python = (): string => process.env["AVS_PYTHON"] ?? resolve("sidecars/.venv/bin/python");
const SCRIPT = resolve("sidecars/mlx_image.py");

export default defineProvider<"image", {
  variant: string; modelPath: string; steps: number; smallTextEncoder: boolean;
  referenceDir: string; imageStrength: number; genScale: number;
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
    ramGB: 6.5, heavy: true, costPerUnit: 0, quality: 0.85, version: "1.4.0", // 1.4.0: an image that reads words is regenerated once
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
    /**
     * Generate at a FRACTION of the canvas, then let the renderer scale up.
     *
     * Cost is superlinear in pixels, not linear — attention is quadratic in token count
     * and tokens track area. Measured on this machine: 0.52 MP (960x540) takes ~24 s and
     * 2.07 MP (1920x1080) takes ~180 s. Four times the pixels, seven and a half times the
     * time, so halving the area buys back more than half the wall clock.
     *
     * Upscaling costs nothing structurally: `shared/ffmpeg.ts` already pre-scales every
     * source to twice the canvas before zoompan, because zoompan samples at integer steps
     * and a larger source hides the jitter. A smaller generation is simply scaled further
     * by a filter that was always going to run.
     *
     * It is not free in QUALITY: 0.67 means a 1280x720 image stretched to a 1920x1080
     * canvas, and detail that was never generated cannot come back. Default 1 — the
     * canvas size, unchanged — so a profile has to ask for the trade.
     */
    genScale: z.number().min(0.1).max(1).default(1),
  }),
  weights: (params) => [params.modelPath],
  async isAvailable() {
    try {
      await access(python());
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
      // Never ask FLUX for lettering: it cannot spell (shared/no-text.ts).
      prompt: noText(unit.input.prompt),
      ...scaled(unit.input.width, unit.input.height, params.genScale),
      seed: unit.seed,
      steps: params.steps,
      outPath: ctx.artifactPath("image", unit.unitId, unit.inputHash, "png"),
    }));

    if (params.genScale !== 1) {
      const first = jobs[0];
      if (first !== undefined) {
        ctx.report("-", `generating at ${first.width}x${first.height} for a ` +
          `${units[0]?.input.width}x${units[0]?.input.height} canvas (genScale ${params.genScale})`);
      }
    }

    // Each image is read back; one that reads words is regenerated once (`verifyNoText`).
    const generate = async function* (batch: ReadonlyArray<(typeof jobs)[number]>) {
      const events = streamJsonl(python(), ["-I", SCRIPT], batch, {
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
          yield { unitId: event.unitId, ok: false as const, error: event.error };
          continue;
        }
        const out = outOfResult(event);
        yield { unitId: event.unitId, ok: true as const, paths: [String(out.imagePath)], out: out as never };
      }
    };
    yield* verifyNoText(jobs, generate, async (path) => textIn(await ocrWords(path, undefined, PHOTO)), ctx.report);
  },
});

/**
 * Canvas size scaled down for generation, floored to a multiple of 16.
 *
 * FLUX rounds both dimensions down to a multiple of 16 itself — a 960x540 request comes
 * back 960x528 — so doing it here means the number in the log is the number produced,
 * and a scale that would round to nothing still yields a usable frame.
 */
function scaled(width: number, height: number, scale: number): { width: number; height: number } {
  const floor16 = (n: number): number => Math.max(256, Math.floor((n * scale) / 16) * 16);
  return { width: floor16(width), height: floor16(height) };
}

/**
 * What a sidecar's `result` event becomes on the artifact's row.
 *
 * A measurement is a column. `peakMemoryGB` is the only honest figure for what a
 * generation cost on this machine — `ps` RSS lies about MLX, which allocates through
 * Metal's unified memory, so a working FLUX shows ~100 MB and a dead one shows the
 * same. The sidecar has always reported it and `ImageOut` has always declared it;
 * the provider dropped it, so the number existed, the column existed, and nothing
 * joined them.
 *
 * Exported from the provider rather than put in a module beside it: a provider may
 * not import a sibling (`no-sibling-providers`), and the rule is right — two
 * providers sharing a private helper is how one starts depending on the other's
 * shape. `shotDesignerSystem` is exported from its own provider for the same reason.
 */
export function outOfResult(
  event: Record<string, unknown>,
): Partial<z.infer<typeof ImageOut>> {
  const peak = event["peakMemoryGB"];
  return {
    imagePath: String(event["imagePath"]),
    width: Number(event["width"]),
    height: Number(event["height"]),
    // Optional, never zero: "this run did not measure it" and "it used no memory"
    // are different claims and only one of them is ever true.
    ...(typeof peak === "number" && Number.isFinite(peak) && peak > 0
      ? { peakMemoryGB: peak }
      : {}),
  };
}
