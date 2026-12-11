import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { badCells, filmDiff, readSsim } from "@cli/film-diff.ts";

/**
 * `avs diff <a> <b>` (plan 07 §4.4): two renders compared frame by frame — framemd5
 * for "the same bytes", SSIM for "how different", and the differing frames grouped
 * into cells with their times. It scores the `footage` corpus, and it is the
 * instrument for every renderer change after it.
 */
describe("the parts that decide", () => {
  test("ffmpeg's ssim stats are read per frame", () => {
    const stats = "n:1 Y:1.000000 U:1.000000 V:1.000000 All:1.000000 (inf)\nn:2 Y:0.912 U:0.95 V:0.95 All:0.930000 (11.5)\n";
    expect(readSsim(stats)).toEqual([1, 0.93]);
  });

  test("consecutive frames below the line are one cell, at its time", () => {
    const ssim = [1, 1, 0.9, 0.8, 0.9, 1, 1, 0.5];
    expect(badCells(ssim, 10, 0.99)).toEqual([
      { fromMs: 200, toMs: 500, frames: 3, minSsim: 0.8 },
      { fromMs: 700, toMs: 800, frames: 1, minSsim: 0.5 },
    ]);
  });
});

const dir = mkdtempSync(join(tmpdir(), "avs-diff-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const a = join(dir, "a.mp4");
const b = join(dir, "b.mp4");
beforeAll(async () => {
  const { path: ffmpeg } = await resolveFfmpeg();
  const make = (out: string, extra: string) => runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", `testsrc=s=320x180:r=30:d=2${extra}`, "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", out]);
  await make(a, "");
  // One changed caption: a bar across the bottom from 1.0 s to 1.5 s.
  await make(b, ",drawbox=x=40:y=140:w=240:h=30:color=white:t=fill:enable='between(t,1,1.5)'");
}, 30_000);

describe("two films", () => {
  test("a film against itself is 1.0: every frame identical, no cell", async () => {
    const d = await filmDiff(a, a);
    expect(d.frames).toEqual([60, 60]);
    expect(d.identical).toBe(60);
    expect(d.meanSsim).toBe(1);
    expect(d.cells).toEqual([]);
  }, 30_000);

  test("one changed caption is one bad cell at the right time", async () => {
    const d = await filmDiff(a, b);
    expect(d.cells).toHaveLength(1);
    const [cell] = d.cells;
    expect(Math.abs(cell!.fromMs - 1000)).toBeLessThanOrEqual(34);
    expect(Math.abs(cell!.toMs - 1500)).toBeLessThanOrEqual(67);
    expect(d.identical).toBeLessThan(60);
  }, 30_000);
});
