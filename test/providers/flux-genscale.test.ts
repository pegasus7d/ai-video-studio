import { describe, expect, test } from "bun:test";
import flux from "@providers/image/mlx-flux2-klein.ts";

/**
 * genScale trades image detail for wall clock. The arithmetic is worth pinning down,
 * because a dimension FLUX cannot use is not an error — it silently rounds, and the
 * video comes out at a size nobody chose.
 */
describe("genScale", () => {
  const parse = (raw: unknown): { genScale: number } => flux.params.parse(raw);

  test("defaults to 1, so nothing changes unless a profile asks", () => {
    expect(parse({}).genScale).toBe(1);
  });

  test("rejects a scale outside the usable range", () => {
    expect(() => parse({ genScale: 0 })).toThrow();
    expect(() => parse({ genScale: 1.5 })).toThrow();
  });

  test("accepts the range ends", () => {
    expect(parse({ genScale: 0.1 }).genScale).toBe(0.1);
    expect(parse({ genScale: 1 }).genScale).toBe(1);
  });
});

/**
 * The flooring rule, exercised through the same arithmetic the provider uses. FLUX
 * rounds down to a multiple of 16 regardless; doing it here keeps the log honest.
 */
describe("scaling to a multiple of 16", () => {
  const floor16 = (n: number, scale: number): number =>
    Math.max(256, Math.floor((n * scale) / 16) * 16);

  test("1920x1080 at 0.67 lands on a legal FLUX size", () => {
    expect(floor16(1920, 0.67)).toBe(1280);
    expect(floor16(1080, 0.67)).toBe(720);
  });

  test("a full-scale canvas is floored too, because 1080 is not a multiple of 16", () => {
    // The sidecar already warns that a 1080 request comes back 1072.
    expect(floor16(1080, 1)).toBe(1072);
    expect(1072 % 16).toBe(0);
  });

  test("never collapses below a size the model can use", () => {
    expect(floor16(540, 0.1)).toBe(256);
  });

  test("halving the canvas quarters the pixel count", () => {
    const full = floor16(1920, 1) * floor16(1080, 1);
    const half = floor16(1920, 0.5) * floor16(1080, 0.5);
    expect(half / full).toBeCloseTo(0.25, 1);
  });
});
