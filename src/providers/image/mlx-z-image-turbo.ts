import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { drawStills, referencesIn, sidecarReady } from "@shared/image-sidecar.ts";
import { noText } from "@shared/no-text.ts";
import "@stages/image/schema.ts";

/**
 * Z-Image Turbo via mflux (ADR 0036): Tongyi-MAI's 6B distilled text-to-image model,
 * Apache-2.0, from `mflux-community/z-image-turbo-mflux-q4` (Apache-2.0, 5.9 GB). Steps
 * and guidance are the model card's: 9 steps, guidance 0 — so there is no negative
 * prompt, and the positive one only says what is there (`positive`).
 */
const SIZES = { "1024": { long: 1280, short: 720, square: 1024 }, "1280": { long: 1536, short: 864, square: 1280 } } as const;
type Size = keyof typeof SIZES;

/** The model's own size for the canvas's orientation (the authors' demo lists them); the renderer scales up. */
export function bucket(width: number, height: number, size: Size): { width: number; height: number } {
  const s = SIZES[size];
  if (width === height) return { width: s.square, height: s.square };
  return width > height ? { width: s.long, height: s.short } : { width: s.short, height: s.long };
}

/** Drops "no people", "without boats": naming a thing puts it in the picture. */
export function positive(prompt: string): string {
  return prompt.replace(/[,;]?\s*\b(?:no|without)\s[^,;.]*/giu, "").trim();
}

export default defineProvider<"image", { modelPath: string; steps: number; size: Size; referenceDir: string; imageStrength: number }>({
  meta: {
    id: "mlx/z-image-turbo", stage: "image", backend: "mlx",
    // Measured: mx.get_peak_memory() 6.66 GB at 720x1280, plus headroom.
    ramGB: 7.5, heavy: true, costPerUnit: 0, quality: 0.9, version: "1.0.0",
  },
  params: z.strictObject({
    modelPath: z.string().default("mflux-community/z-image-turbo-mflux-q4"),
    steps: z.number().int().positive().default(9),
    size: z.enum(["1024", "1280"]).default("1024"),
    /** Folder of reference stills, one per beat (cycled): image-to-image instead of text-to-image. */
    referenceDir: z.string().default(""),
    /** How much of the reference is kept: 0 ignores it, 1 returns it nearly unchanged. */
    imageStrength: z.number().min(0).max(1).default(0.45),
  }),
  weights: (params) => [params.modelPath],
  isAvailable: sidecarReady,
  async *run(units, params, ctx) {
    if (units.length === 0) return;
    const references = await referencesIn(params.referenceDir, (m) => ctx.report("-", m));
    const jobs = units.map((unit, i) => ({
      unitId: unit.unitId, prompt: positive(noText(unit.input.prompt)), seed: unit.seed, steps: params.steps,
      ...bucket(unit.input.width, unit.input.height, params.size),
      ...(references.length === 0 ? {} : { referencePath: references[i % references.length], imageStrength: params.imageStrength }),
      outPath: ctx.artifactPath("image", unit.unitId, unit.inputHash, "png"),
    }));
    yield* drawStills("mlx/z-image-turbo", jobs, { AVS_IMAGE_VARIANT: "z_image_turbo", AVS_IMAGE_MODEL_PATH: params.modelPath }, ctx);
  },
});
