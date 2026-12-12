import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { colourMatch, frameSteps, glitches, loopArgs, loopFrames } from "@shared/cinemagraph.ts";

/**
 * The model's clip made into a seamless cinemagraph loop (ADR 0030, i2v #8): a content pop
 * softened, flicker evened out, colour put back to the still's, the last frames crossfaded
 * into the first, and slowed 2x for a long shot. Never played backwards.
 */
const frame = (v: number, n = 16) => new Uint8Array(n).fill(v);

describe("the glitch detector", () => {
  test("a step is the mean absolute difference between neighbouring frames", () => {
    expect(frameSteps([frame(10), frame(12), frame(9)])).toEqual([2, 3]);
  });

  test("a step over 3x the clip's median is a pop; ordinary steps are not", () => {
    // A slow drift of ~1.6 a frame with one jump of 9 between frames 5 and 6 (as measured: 37 -> 38).
    const values = [0, 1.6, 3.2, 4.8, 6.4, 8, 17, 18.6, 20.2, 21.8];
    const steps = frameSteps(values.map((v) => frame(Math.round(v * 10))));
    expect(glitches(steps)).toEqual([5]);
  });

  test("a clip with no pop has none, and a still clip is not all pops", () => {
    expect(glitches([1.6, 1.5, 1.7, 1.6, 2])).toEqual([]);
    expect(glitches([0, 0, 0, 0.2, 0])).toEqual([]);
  });
});

describe("matching the clip's colour to the still", () => {
  test("gain and offset per channel take frame 0's mean and spread to the still's", () => {
    // rgb24: frame 0 is the still darker by 20 in red only.
    const still = new Uint8Array([100, 50, 30, 200, 150, 130]);
    const clip = new Uint8Array([80, 50, 30, 180, 150, 130]);
    const m = colourMatch(clip, still);
    expect(m.gain).toEqual([1, 1, 1]);
    expect(m.offset).toEqual([20, 0, 0]);
  });

  test("never more than a gentle correction", () => {
    const m = colourMatch(new Uint8Array([0, 0, 0, 10, 10, 10]), new Uint8Array([0, 0, 0, 250, 250, 250]));
    for (const g of m.gain) expect(g).toBeLessThanOrEqual(1.25);
  });
});

describe("the loop graph", () => {
  const graph = (o: Partial<Parameters<typeof loopArgs>[0]> = {}) =>
    loopArgs({ src: "raw.avi", out: "o.mp4", frames: 49, fps: 24, glitches: [], slow: false, ...o }).join(" ");

  test("deflickers, and crossfades the last 12 frames into the first: 49 frames loop as 37", () => {
    const g = graph();
    expect(g).toContain("deflicker=size=7:mode=am");
    expect(g).toContain("trim=start_frame=12");
    expect(g).toContain("trim=end_frame=12");
    // Derived from the frame count, not hard-coded: offset (49 - 24) / 24, duration 12 / 24.
    expect(g).toContain("xfade=transition=fade:duration=0.5000:offset=1.0417");
    expect(loopFrames(49, false)).toBe(37);
    expect(graph({ frames: 73 })).toContain("offset=2.0417");
  });

  test("never plays the clip backwards", () => {
    expect(graph()).not.toContain("reverse");
    expect(graph({ slow: true })).not.toContain("reverse");
  });

  test("softens each pop over ~4 frames after it, and leaves a clean clip alone", () => {
    const g = graph({ glitches: [37] });
    expect(g).toContain("tmix=frames=4:weights='1 1 1 1'");
    expect(g).toContain("enable='between(n,38,40)'");
    expect(graph()).not.toContain("tmix");
  });

  test("applies the colour match when given", () => {
    expect(graph({ colour: { gain: [1, 1, 1], offset: [20, 0, -3] } })).toContain("lutrgb=r='clip(val*1.000+20.0,0,255)'");
  });

  test("slow: two periods interpolated at half speed, one kept — 74 frames", () => {
    const g = graph({ slow: true });
    expect(g).toContain("minterpolate=fps=24");
    expect(g).toContain("trim=end_frame=74");
    expect(loopFrames(49, true)).toBe(74);
  });

  test("real ffmpeg: 49 frames in, 37 out; slowed, 74", async () => {
    const { path: ffmpeg } = await resolveFfmpeg();
    const dir = mkdtempSync(join(tmpdir(), "avs-loop-"));
    const raw = join(dir, "raw.avi");
    await runCommand(ffmpeg, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=64x112:rate=24", "-frames:v", "49", raw]);
    const count = async (p: string) => Number((await runCommand(ffmpeg.replace(/ffmpeg$/u, "ffprobe"),
      ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", p])).stdout.trim());
    for (const slow of [false, true]) {
      const out = join(dir, `${slow}.mp4`);
      const r = await runCommand(ffmpeg, ["-v", "error", ...loopArgs({ src: raw, out, frames: 49, fps: 24, glitches: [30], slow })]);
      expect(r.stderr).toBe("");
      expect(await count(out)).toBe(loopFrames(49, slow));
    }
  }, 60_000);
});
