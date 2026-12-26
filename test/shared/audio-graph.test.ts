import { describe, expect, test } from "bun:test";
import { audioFilter, readLoudness, TARGET_LUFS } from "@shared/audio-graph.ts";

/**
 * Narration clips are laid along a timeline, not stacked at zero.
 *
 * The browser renderer's first working video was seven seconds long and played
 * every narration clip at once, on top of each other, under a thirty-seven second
 * film. Two faults: `amix` with no delay starts every input at t=0, and
 * `-shortest` then ended the whole video with the shortest clip.
 *
 * Pure, and tested without ffmpeg, because what belongs where in time is
 * arithmetic — the sort of thing that is obvious in a test and invisible in a
 * forty-argument command line.
 */
const track = (over: Record<string, unknown> = {}) => ({
  id: "nar-0", assetId: "a", role: "narration" as const, startMs: 0, gainDb: 0, ...over,
});

const LEVEL = "aformat=channel_layouts=stereo,volume=0.00dB,aresample=192000,alimiter=limit=-1.5dB:level=disabled:attack=5:release=50,aresample=48000";

describe("audioFilter", () => {
  test("no audio is no filter, not an empty graph ffmpeg will reject", () => {
    expect(audioFilter([])).toBeUndefined();
  });

  test("delays each clip to where it belongs on the timeline", () => {
    const f = audioFilter([track(), track({ id: "nar-1", startMs: 4000 })]) ?? "";
    expect(f).toContain("adelay=4000|4000");
  });

  test("a clip at zero still goes through the same path, so the graph is uniform", () => {
    const f = audioFilter([track()]) ?? "";
    expect(f).toContain("adelay=0|0");
  });

  test("applies gain where a shot asked to be quieter", () => {
    const f = audioFilter([track({ gainDb: -6 })]) ?? "";
    expect(f).toContain("volume=-6dB");
  });

  test("leaves gain out when it is zero, because volume=0dB is noise in the graph", () => {
    expect(audioFilter([track()]) ?? "").toStartWith("[1:a]adelay=0|0[d0];");
  });

  test("mixes without normalising, so two clips do not halve each other", () => {
    // amix normalises by default: two narration clips that never overlap would
    // each come out at half volume for the whole video.
    const f = audioFilter([track(), track({ id: "nar-1", startMs: 1000 })]) ?? "";
    expect(f).toContain("normalize=0");
    expect(f).toContain("inputs=2");
  });

  test("names its output [a], which is what the caller maps", () => {
    expect(audioFilter([track()]) ?? "").toMatch(/\[a\]$/u);
  });

  test("offsets the input index, because input 0 is the video pipe", () => {
    const f = audioFilter([track()]) ?? "";
    expect(f).toContain("[1:a]");
    expect(f).not.toContain("[0:a]");
  });

  test("one clip still goes through amix, so the output label always exists", () => {
    expect(audioFilter([track()]) ?? "").toContain("amix=inputs=1");
  });

  /** ADR 0017's audio out-point: a v2 track plays a window of its asset, with edges. */
  test("a track with an in- and out-point is cut to that window and faded before it is placed", () => {
    const f = audioFilter([track({ startMs: 1000, inMs: 500, outMs: 2500, fadeInMs: 100, fadeOutMs: 200 })]) ?? "";
    expect(f).toBe(`[1:a]atrim=start=0.5:end=2.5,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.1,afade=t=out:st=1.8:d=0.2,adelay=1000|1000[d0];[d0]amix=inputs=1:normalize=0,${LEVEL}[a]`);
  });

  test("a v1 track's graph is exactly what it was", () => {
    expect(audioFilter([track({ startMs: 300, gainDb: -3 })])).toBe(`[1:a]adelay=300|300,volume=-3dB[d0];[d0]amix=inputs=1:normalize=0,${LEVEL}[a]`);
  });

  /** The inference audit, fix 10: single-pass loudnorm rides the gain through the whole film. */
  test("the mix gets one constant gain and a true-peak limit, never a gain rider", () => {
    const f = audioFilter([track(), track({ id: "bed", role: "music", gainDb: -17 })], { gainDb: 10.24 }) ?? "";
    expect(f).not.toContain("loudnorm");
    expect(f).toContain("volume=10.24dB");
    // Limited at 192 kHz, so peaks between samples count; back to 48 kHz for aac.
    expect(f).toMatch(/aresample=192000,alimiter=limit=-1\.5dB[^,]*,aresample=48000\[a\]$/u);
  });

  test("the mix is stereo before it is levelled, so what is measured is what is heard", () => {
    expect(audioFilter([track()]) ?? "").toContain("normalize=0,aformat=channel_layouts=stereo,volume=");
  });

  test("a renderer with one input per shot says where its audio inputs start", () => {
    expect(audioFilter([track()], { firstInput: 7 }) ?? "").toMatch(/^\[7:a\]/u);
  });
});

describe("readLoudness", () => {
  const log = (i: string): string => `[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         ${i} LUFS\n    Threshold: -34.2 LUFS\n`;
  test("the gain is the distance to the target", () => {
    expect(readLoudness(log("-24.2"))).toBeCloseTo(TARGET_LUFS + 24.2, 5);
  });
  test("silence is left alone: there is nothing to raise", () => {
    expect(readLoudness(log("-70.0"))).toBe(0);
    expect(readLoudness(log("-inf"))).toBe(0);
  });
  test("a log with no summary is an error, not a quiet film", () => {
    expect(() => readLoudness("nothing here")).toThrow(/loudness/u);
  });
});
