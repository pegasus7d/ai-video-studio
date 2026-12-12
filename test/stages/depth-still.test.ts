import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import depth from "@stages/depth/stage.ts";
import { PYTHON } from "@shared/track-sidecar.ts";

/**
 * Motion B's input: the depth stage layers the person's own pictures — only theirs, and
 * each picture once however many beats hold it. Generated images are not layered.
 */
const image = (i: number, out: Record<string, unknown>) => ({ stage: "image", unitId: `image-000${i}`, out: { width: 1920, height: 1080, ...out } });
const upstream = [
  image(0, { imagePath: "/store/image/a.png", source: "/up/a.png", morePaths: ["/store/image/b.png"] }),
  image(1, { imagePath: "/store/image/a.png", source: "/up/a.png" }), // held
  image(2, { imagePath: "/store/image/gen.png" }), // generated
] as never;
const ctx = { seed: 1, request: { canvas: { width: 1920, height: 1080, fps: 30 } } } as never;

describe("depth on stills", () => {
  test("one unit per supplied picture, named for the picture compose shows", async () => {
    const units = await depth.plan(upstream, ctx);
    expect(units.map((u) => [u.unitId, u.input.clipPath])).toEqual([
      ["depth-img-0000", "/store/image/a.png"], ["depth-img-0000-1", "/store/image/b.png"],
    ]);
    expect(units.every((u) => u.seed === 0)).toBe(true);
  });
});

/** The sidecar's layering, called on its own with a synthetic depth map (no model). */
function layered(): { alphaIn: number; alphaOut: number; bgCentre: number[]; fgShape: number[]; bgShape: number[]; edge: boolean } {
  const code = `import json,sys; sys.path.insert(0,"sidecars"); import numpy as np
from track_depth import layers, MARGIN
rgb = np.zeros((90, 160, 3), np.uint8); rgb[:, :] = (200, 30, 30); rgb[30:60, 60:100] = (255, 255, 255)
d = np.full((90, 160), 0.2, np.float32); d[30:60, 60:100] = 1.0
fg, bg = layers(rgb, d); pad = round(160 * MARGIN)
sys.__stdout__.write(json.dumps({"alphaIn": int(fg[45, 80 + pad, 3]), "alphaOut": int(fg[5, 5 + pad, 3]),
  "bgCentre": [int(v) for v in bg[45, 80 + pad]], "fgShape": list(fg.shape), "bgShape": list(bg.shape),
  "edge": bool((bg[:, 0] == bg[:, pad]).all())}))`;
  const r = Bun.spawnSync([PYTHON, "-I", "-c", code]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

describe.skipIf(!existsSync(PYTHON))("sidecars/track_depth.py layers", () => {
  test("the near part is opaque in the foreground and absent around it", () => {
    const l = layered();
    expect(l.alphaIn).toBe(255);
    expect(l.alphaOut).toBe(0);
  });

  test("the background has the near part inpainted from what surrounds it, not a hole or a ghost", () => {
    const [r, g, b] = layered().bgCentre;
    expect(r).toBeGreaterThan(150);
    expect(g).toBeLessThan(120);
    expect(b).toBeLessThan(120);
  });

  test("both layers are edge-stretched by the margin each side, so a slide never shows an edge", () => {
    const l = layered();
    expect(l.fgShape).toEqual([90, 176, 4]);
    expect(l.bgShape).toEqual([90, 176, 3]);
    expect(l.edge).toBe(true);
  });
});
