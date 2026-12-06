import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { solidPng } from "@shared/png.ts";
import "@stages/image/schema.ts";

/** A solid frame whose colour is a function of the unit's seed, so runs are reproducible
 *  and consecutive shots are visibly distinct when you watch the mock render. */
export default defineProvider<"image", Record<never, never>>({
  meta: {
    id: "mock/image", stage: "image", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),
  async *run(units, _params, ctx) {
    for (const unit of units) {
      const { width, height } = unit.input;
      const h = Math.abs(unit.seed) % 360;
      const imagePath = ctx.artifactPath("image", unit.unitId, unit.inputHash, "png");
      await mkdir(dirname(imagePath), { recursive: true });
      await writeFile(imagePath, solidPng(width, height, hueToRgb(h)));
      yield { unitId: unit.unitId, ok: true, paths: [imagePath], out: { imagePath, width, height } };
    }
  },
});

/** Full-saturation hue -> RGB. Keeps consecutive mock shots easy to tell apart. */
function hueToRgb(hue: number): { r: number; g: number; b: number } {
  const c = 255;
  const x = Math.round(c * (1 - Math.abs(((hue / 60) % 2) - 1)));
  const sector = Math.floor(hue / 60) % 6;
  const table: ReadonlyArray<readonly [number, number, number]> = [
    [c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x],
  ];
  const [r, g, b] = table[sector] ?? [c, c, c];
  return { r, g, b };
}
