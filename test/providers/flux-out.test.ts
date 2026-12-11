import { describe, expect, test } from "bun:test";
import { ImageOut } from "@stages/image/schema.ts";
import { outOfResult } from "@providers/image/mlx-flux2-klein.ts";

/**
 * A measurement is a column on its row.
 *
 * The sidecar reports `peakMemoryGB` on every unit — it is the only honest figure
 * for what a generation cost, because `ps` RSS lies about MLX, which allocates
 * through Metal's unified memory. `ImageOut` has DECLARED the field since the schema
 * was written, and the provider has always dropped it on the floor: the number
 * existed, the column existed, and nothing joined them.
 *
 * Extracted as a function so it is testable without a python process. A mapping that
 * can only be exercised by running FLUX is a mapping nobody tests.
 */
describe("what a result event becomes", () => {
  test("the peak memory survives, because the column was always there", () => {
    const out = outOfResult({
      unitId: "image-0000", ok: true, imagePath: "/a/b.png",
      width: 1280, height: 720, peakMemoryGB: 5.33,
    });
    expect(ImageOut.parse(out).peakMemoryGB).toBe(5.33);
  });

  test("a sidecar that reports no peak yields an out without the field", () => {
    // Optional, not zero. "This run did not measure it" and "it used no memory" are
    // different claims and only one of them is ever true.
    const out = outOfResult({
      unitId: "image-0000", ok: true, imagePath: "/a/b.png", width: 1280, height: 720,
    });
    expect(ImageOut.parse(out).peakMemoryGB).toBeUndefined();
    expect("peakMemoryGB" in out).toBe(false);
  });

  test("a peak that is not a number is dropped rather than coerced", () => {
    const out = outOfResult({
      unitId: "image-0000", ok: true, imagePath: "/a/b.png",
      width: 1280, height: 720, peakMemoryGB: "lots",
    });
    expect(ImageOut.parse(out).peakMemoryGB).toBeUndefined();
  });

  test("the size comes through as numbers, as it always did", () => {
    const out = outOfResult({
      unitId: "image-0000", ok: true, imagePath: "/a/b.png", width: 1280, height: 720,
    });
    expect(out.width).toBe(1280);
    expect(out.height).toBe(720);
  });

  test("a result missing its path is refused by the schema, not half-built", () => {
    expect(() => ImageOut.parse(outOfResult({ unitId: "x", ok: true })))
      .toThrow();
  });
});
