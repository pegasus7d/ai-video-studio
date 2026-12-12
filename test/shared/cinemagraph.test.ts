import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { colourDrift, colourMatch, drift, frameSteps, glitches, loopArgs, loopFrames, movingArea, MAX_COLOUR_DRIFT, MAX_DRIFT, MIN_MOVING_AREA } from "@shared/cinemagraph.ts";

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
  test("matches the mean of several frames, not frame 0 alone", () => {
    const still = new Uint8Array([100, 50, 30, 200, 150, 130]);
    // Frame 0 is the still; the kept frames that follow are 20 brighter in red.
    const later = new Uint8Array([120, 50, 30, 220, 150, 130]);
    expect(colourMatch([later, later], still).offset).toEqual([-20, 0, 0]);
  });

  test("gain and offset per channel take frame 0's mean and spread to the still's", () => {
    // rgb24: frame 0 is the still darker by 20 in red only.
    const still = new Uint8Array([100, 50, 30, 200, 150, 130]);
    const clip = new Uint8Array([80, 50, 30, 180, 150, 130]);
    const m = colourMatch([clip], still);
    expect(m.gain).toEqual([1, 1, 1]);
    expect(m.offset).toEqual([20, 0, 0]);
  });

  test("never more than a gentle correction", () => {
    const m = colourMatch([new Uint8Array([0, 0, 0, 10, 10, 10])], new Uint8Array([0, 0, 0, 250, 250, 250]));
    for (const g of m.gain) expect(g).toBeLessThanOrEqual(1.25);
  });
});

/**
 * Did anything move? (quality plan 2, B.) The text gate said yes to 6 of 6 pictures in
 * run_mxkuetws; three clips moved under 4 % of the frame, and one changed into another
 * picture (drift 38). An rgb24 frame of n pixels here; grey is taken inside.
 */
const rgb = (greys: ReadonlyArray<number>) => new Uint8Array(greys.flatMap((g) => [g, g, g]));

describe("the clip check", () => {
  test("a static clip moves nowhere and drifts nowhere", () => {
    const frames = Array.from({ length: 10 }, () => rgb([10, 80, 160, 240]));
    expect(movingArea(frames)).toBe(0);
    expect(drift(frames)).toBe(0);
  });

  test("half the pixels oscillating: about half the frame moves", () => {
    const frames = Array.from({ length: 12 }, (_, i) => rgb([100, 100, i % 2 === 0 ? 60 : 140, i % 2 === 0 ? 140 : 60]));
    expect(movingArea(frames)).toBeCloseTo(0.5, 1);
  });

  test("a clip whose last frame differs everywhere drifts past the limit", () => {
    const frames = [...Array.from({ length: 9 }, () => rgb([40, 40, 40, 40])), rgb([200, 200, 200, 200])];
    expect(drift(frames)).toBeGreaterThan(MAX_DRIFT);
  });

  test("a whole-frame brightness change alone is not movement", () => {
    const frames = Array.from({ length: 10 }, (_, i) => rgb([10 + 3 * i, 80 + 3 * i, 160 + 3 * i, 200 + 3 * i]));
    expect(movingArea(frames)).toBe(0);
  });

  test("gentle motion counts: a pixel varying by 2 grey levels moves (mist measured 0 % at the old 6)", () => {
    const frames = Array.from({ length: 12 }, (_, i) => rgb([100, 100, i % 2 === 0 ? 98 : 102, i % 2 === 0 ? 102 : 98]));
    expect(movingArea(frames)).toBeCloseTo(0.5, 1);
  });

  test("but a pixel varying by under a grey level does not", () => {
    const frames = Array.from({ length: 12 }, (_, i) => rgb([100, 100, i % 2 === 0 ? 100 : 101, 100]));
    expect(movingArea(frames)).toBe(0);
  });

  test("the thresholds: under 5 % moving, a drift over 25, or a colour drift over 7", () => {
    expect(MIN_MOVING_AREA).toBe(0.05);
    expect(MAX_DRIFT).toBe(25);
    expect(MAX_COLOUR_DRIFT).toBe(7);
  });
});

describe("the colour drift", () => {
  // Orange and a purple of about the same grey level: the grey drift cannot see the change.
  const orange = new Uint8Array([200, 100, 20, 200, 100, 20]);
  const purple = new Uint8Array([130, 100, 230, 130, 100, 230]);

  test("a lava that turns orange -> purple drifts in colour, though barely in grey", () => {
    const frames = [orange, orange, orange, purple, purple];
    expect(drift(frames)).toBeLessThan(MAX_DRIFT);
    expect(colourDrift(frames)).toBeGreaterThan(MAX_COLOUR_DRIFT);
  });

  test("a colour that changes mid-clip and comes back is caught by the middle frame", () => {
    expect(colourDrift([orange, orange, purple, orange, orange])).toBeGreaterThan(MAX_COLOUR_DRIFT);
  });

  test("a brightness change is not a colour change", () => {
    const frames = Array.from({ length: 6 }, (_, i) => rgb([40 + 20 * i, 90 + 20 * i]));
    expect(colourDrift(frames)).toBe(0);
    expect(colourDrift([orange])).toBe(0);
  });
});

describe("the loop graph", () => {
  const graph = (o: Partial<Parameters<typeof loopArgs>[0]> = {}) =>
    loopArgs({ src: "raw.avi", out: "o.mp4", frames: 49, fps: 24, glitches: [], slow: false, ...o }).join(" ");

  test("drops the first 5 frames before anything else: frame 0 is the still, and 0->1 and 4->5 are the pops", () => {
    expect(graph()).toStartWith("-y -i raw.avi -filter_complex [0:v]trim=start_frame=5,setpts=PTS-STARTPTS,");
  });

  test("deflickers, and crossfades the last frames of the 44 kept into the first: 49 frames loop as 33", () => {
    const g = graph();
    expect(g).toContain("deflicker=size=7:mode=am");
    // A quarter of 44 is 11, under the 12 the seam was measured at.
    expect(g).toContain("[a]trim=start_frame=11");
    expect(g).toContain("trim=end_frame=11");
    // Derived from the frame count, not hard-coded: offset (44 - 22) / 24, duration 11 / 24.
    expect(g).toContain("xfade=transition=fade:duration=0.4583:offset=0.9167");
    expect(loopFrames(49, false)).toBe(33);
    expect(graph({ frames: 73 })).toContain("offset=1.8333");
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

  test("slow: two periods interpolated at half speed, one kept — 66 frames", () => {
    const g = graph({ slow: true });
    expect(g).toContain("minterpolate=fps=24");
    expect(g).toContain("trim=end_frame=66");
    expect(loopFrames(49, true)).toBe(66);
  });

  test("real ffmpeg: 49 frames in, 33 out; slowed, 66", async () => {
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
