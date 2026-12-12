import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import type { Point } from "@shared/demo-zoom.ts";
import { CENTRE } from "@shared/sub-shots.ts";

/**
 * Where in a picture the camera should push: the busiest third of it, leaning to the
 * centre. Edges on a 64×36 grey thumbnail, a box sum, a centre weight — no model.
 * ponytail: edge density is a cheap saliency; it likes texture (foliage, text) as much
 * as faces. A face/landmark pass is the upgrade if pushes land on the wrong thing.
 */
const W = 64, H = 36;
/** How far the centre pull reaches, in frames: a patch half a frame out weighs ~0.25. */
const SIGMA = 0.3;

export function focusFromGray(g: ArrayLike<number>, w: number, h: number): Point {
  // Forward differences, as an integral image so every box is four lookups.
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = g[y * w + x]!;
      const e = (x + 1 < w ? Math.abs(g[y * w + x + 1]! - v) : 0) + (y + 1 < h ? Math.abs(g[(y + 1) * w + x]! - v) : 0);
      sum[(y + 1) * (w + 1) + x + 1] = e + sum[y * (w + 1) + x + 1]! + sum[(y + 1) * (w + 1) + x]! - sum[y * (w + 1) + x]!;
    }
  }
  const bw = Math.max(1, Math.round(w / 3)), bh = Math.max(1, Math.round(h / 3));
  const box = (x0: number, y0: number) => {
    const x1 = Math.min(w, x0 + bw), y1 = Math.min(h, y0 + bh);
    return sum[y1 * (w + 1) + x1]! - sum[y0 * (w + 1) + x1]! - sum[y1 * (w + 1) + x0]! + sum[y0 * (w + 1) + x0]!;
  };
  let best = 0;
  let at = CENTRE;
  for (let y0 = 0; y0 + bh <= h; y0++) {
    for (let x0 = 0; x0 + bw <= w; x0++) {
      const p = { x: (x0 + bw / 2) / w, y: (y0 + bh / 2) / h };
      const score = box(x0, y0) * Math.exp(-((p.x - 0.5) ** 2 + (p.y - 0.5) ** 2) / (2 * SIGMA * SIGMA));
      if (score > best) { best = score; at = p; }
    }
  }
  return at;
}

/** The focus of an image file; the centre when it cannot be read, never a failed film. */
export async function focusOf(path: string): Promise<Point> {
  try {
    const { path: ffmpeg } = await resolveFfmpeg();
    const proc = Bun.spawn([ffmpeg, "-v", "error", "-i", path, "-frames:v", "1",
      "-vf", `scale=${W}:${H},format=gray`, "-f", "rawvideo", "pipe:1"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const [bytes, code] = await Promise.all([new Response(proc.stdout).arrayBuffer(), proc.exited]);
    if (code !== 0 || bytes.byteLength !== W * H) return CENTRE;
    return focusFromGray(new Uint8Array(bytes), W, H);
  } catch {
    return CENTRE;
  }
}
