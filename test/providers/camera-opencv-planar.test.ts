import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import provider from "@providers/camera/opencv-planar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { PYTHON } from "@shared/track-sidecar.ts";
import { CameraPath } from "@shared/tracks.ts";

/**
 * The sidecar's estimator, called on its own (no clip, no artifact store): a textured
 * 640x360 scene, and the same scene seen after the camera moved. Python, because the
 * estimator is OpenCV in the sidecar env.
 */
function estimate(script: string): Record<string, unknown> {
  const code = `import json,sys; sys.path.insert(0,"sidecars"); import numpy as np, cv2
from track_camera import estimate, track
rng = np.random.default_rng(1)
scene = cv2.GaussianBlur((rng.random((420, 1800)) * 255).astype(np.uint8), (5, 5), 0)
scene = cv2.cvtColor(scene, cv2.COLOR_GRAY2BGR)
view = lambda x, y: scene[y:y + 360, x:x + 640].copy()
${script}
sys.__stdout__.write(json.dumps(out))`;
  const r = Bun.spawnSync([PYTHON, "-I", "-c", code]);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return JSON.parse(r.stdout.toString());
}

describe("opencv/planar", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("camera");
    expect(provider.meta.id).toBe("opencv/planar");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // The camera pans right by 100 px: the anchor's content moves 100 px LEFT on screen.
  test("a synthetic pan of 100 px yields a translation of 100 ± 1", () => {
    const out = estimate(`out = estimate(view(120, 30), view(220, 30))`);
    expect(out["status"]).toBe("measured");
    const h = out["anchorToFrame"] as number[][];
    expect(Math.abs(h[0]![2]! - -100)).toBeLessThanOrEqual(1);
    expect(Math.abs(h[1]![2]!)).toBeLessThanOrEqual(1);
  });

  test("a frame with < 12 inliers is `unresolved` with the reason", () => {
    // A flat grey frame has no features to match: nothing to fit.
    const out = estimate(`out = estimate(view(120, 30), np.full((360, 640, 3), 128, np.uint8))`);
    expect(out["status"]).toBe("unresolved");
    expect(String(out["reason"])).toMatch(/12/u);
    expect(out["anchorToFrame"]).toBeUndefined();
  });

  test("a pan longer than the frame stays locked through keyframes", () => {
    // 1000 px in 40 steps of 25: after 640 px nothing of the anchor is in view.
    const out = estimate(`res = track([view(25 * i, 30) for i in range(41)], None)
out = {"status": [r["status"] for r in res], "tx": [r["anchorToFrame"][0][2] for r in res]}`);
    expect((out["status"] as string[]).every((s) => s === "measured")).toBe(true);
    expect(Math.abs((out["tx"] as number[]).at(-1)! - -1000)).toBeLessThanOrEqual(2);
  }, 30_000); // 4.4 s on a quiet machine: bun's 5 s fails whenever another job runs

  // Through the sidecar protocol on a real clip: a 640x360 window sliding 200 px/s over a
  // still noise texture. (Over ffmpeg's testsrc2 — repeated bars, a moving square, a
  // clock — 7 of 10 frames are `unresolved`: an honest no, not a wrong lock.)
  test("a clip panning 200 px/s gives a path in fractions of the frame, every sample locked", async () => {
    if (!(await provider.isAvailable()).ok) return;
    const dir = mkdtempSync(join(tmpdir(), "camera-"));
    const clipPath = join(dir, "pan.mp4");
    const { path: ffmpeg } = await resolveFfmpeg();
    const tex = join(dir, "tex.png");
    await runOrThrow(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "color=gray:s=1280x360,noise=alls=100,gblur=sigma=1.5", "-frames:v", "1", tex]);
    await runOrThrow(ffmpeg, ["-v", "error", "-loop", "1", "-framerate", "10", "-t", "1", "-i", tex,
      "-vf", "crop=640:360:'t*200':0", "-pix_fmt", "yuv420p", "-crf", "12", clipPath]);
    const ctx = { signal: undefined, report: () => undefined,
      artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`) } as never;
    const units = [{ unitId: "camera-0000", inputHash: "h", seed: 0, input: { clipPath, durationMs: 1000 } }];
    const results = [];
    for await (const r of provider.run(units, provider.params.parse({ fps: 10 }), ctx)) results.push(r);
    const r = results[0]!;
    if (!r.ok) throw new Error(r.error);
    expect([r.out.frames, r.out.measured]).toEqual([10, 10]);
    const last = CameraPath.parse(JSON.parse(readFileSync(r.out.cameraPath, "utf8"))).frames.at(-1)!;
    expect(last.anchorToFrame![0]![2]!).toBeCloseTo(-(200 * last.tMs) / 1000 / 640, 2);
  }, 30_000);
});
