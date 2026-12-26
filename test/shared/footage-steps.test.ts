import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV2 } from "@core/timeline.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { extractFootage, placements, sourceFrameAt } from "@shared/footage.ts";

/**
 * Owner rule (2026-12-26): every output frame moves the source on by the same amount.
 * A soft dot crosses the clip at a constant speed, so where it is in each extracted
 * frame IS the source position, and an uneven step (1,2,1,2: judder) shows in it.
 */
const W = 320, H = 64, SECONDS = 2, START = 40, TRAVEL = 100;
const film = (rate: number, fps: number, durationMs: number, loop = false) => TimelineV2.parse({
  version: 2, canvas: { width: W, height: H, fps }, assets: { clip: "clip.mp4" },
  segments: [{ id: "body", kind: "body", startMs: 0, durationMs, captions: { cues: [] }, shots: [
    { id: "clip", startMs: 0, durationMs, elements: [
      { id: "v", kind: "video", assetId: "clip", inMs: 0, rate, loop, startMs: 0, durationMs, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 } }] }] }],
  audio: [],
});

async function dotPositions(srcFps: number, rate: number, filmFps: number): Promise<number[]> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const dir = mkdtempSync(join(tmpdir(), "avs-steps-"));
  const quiet = ["-y", "-hide_banner", "-loglevel", "error"];
  await runOrThrow(ffmpeg, [...quiet, "-f", "lavfi", "-i",
    `color=black:s=${W}x${H}:r=${srcFps}:d=${SECONDS},format=gray,geq=lum='16+200*exp(-(pow(X-${START}-${TRAVEL}*N/${srcFps},2)+pow(Y-32,2))/200)'`,
    "-c:v", "libx264", "-crf", "8", "-pix_fmt", "yuv420p", join(dir, "clip.mp4")]);
  // Stops short of the clip's end, where a held last frame is right.
  const t = film(rate, filmFps, Math.floor((SECONDS * 1000 * 0.8) / rate));
  const footage = await extractFootage(t, () => join(dir, "clip.mp4"), join(dir, "f"), 1);
  const raw = join(dir, "all.gray");
  await runOrThrow(ffmpeg, [...quiet, "-i", join(dir, "f", "v0", "%06d.jpg"), "-vf", "format=gray", "-f", "rawvideo", raw]);
  const px = await Bun.file(raw).bytes();
  const [p] = placements(t);
  const shown = Array.from({ length: footage.counts[0]! }, (_, n) => sourceFrameAt(p!, n / filmFps, filmFps)!);
  expect(shown.at(-1)).toBeLessThan(footage.counts[0]!);
  return shown.map((k) => {
    let [sum, at] = [0, 0];
    for (let i = 0; i < W * H; i++) {
      const v = Math.max(0, px[k * W * H + i]! - 40);
      sum += v; at += v * (i % W);
    }
    return at / sum;
  });
}

describe("the source moves on by the same amount every film frame", () => {
  for (const [src, rate, fps] of [
    [30, 1, 30], [60, 1, 30], [30, 2, 30], [30, 3, 30],
    [24, 1, 30], [25, 1, 30], [16, 1, 30], [50, 1, 30], [30, 1, 24],
    [30, 1.5, 30], [30, 0.75, 30], [30, 1.25, 30], [30, 0.5, 30], [30, 0.25, 30], [24, 1.5, 30],
  ] as const) {
    test.concurrent(`${src} fps at ${rate}x in a ${fps} fps film`, async () => {
      const at = await dotPositions(src, rate, fps);
      const want = (TRAVEL * rate) / fps;
      expect(at.length).toBeGreaterThan(10);
      // Every frame where an even step puts it. ffmpeg's interpolator moves blocks by whole pixels, so
      // under 1 px is its own noise; picking frames by time was 1.7 to 3.3 px out on the uneven pairs.
      expect(Math.max(...at.map((x, n) => Math.abs(x - START - n * want)))).toBeLessThan(1);
    }, 60_000);
  }

  test("a 1 s, 24 fps loop fills a 2.5 s element in a 30 fps film with its own frames, seam included", async () => {
    const { path: ffmpeg } = await resolveFfmpeg();
    const dir = mkdtempSync(join(tmpdir(), "avs-steps-loop-"));
    await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", `testsrc2=s=${W}x${H}:r=24:d=1`,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "clip.mp4")]);
    const footage = await extractFootage(film(1, 30, 2500, true), () => join(dir, "clip.mp4"), join(dir, "f"), 1);
    expect(footage.counts).toEqual([75]);
  }, 60_000);
});
