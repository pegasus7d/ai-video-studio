import { describe, expect, test } from "bun:test";
import { audioFilter, LOUDNESS } from "@shared/audio-graph.ts";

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
    expect(audioFilter([track()]) ?? "").not.toContain("volume=");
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
    expect(f).toBe(`[1:a]atrim=start=0.5:end=2.5,asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.1,afade=t=out:st=1.8:d=0.2,adelay=1000|1000[d0];[d0]amix=inputs=1:normalize=0,${LOUDNESS}[a]`);
  });

  test("a v1 track's graph is exactly what it was", () => {
    expect(audioFilter([track({ startMs: 300, gainDb: -3 })])).toBe(`[1:a]adelay=300|300,volume=-3dB[d0];[d0]amix=inputs=1:normalize=0,${LOUDNESS}[a]`);
  });

  test("the final mix is brought to -14 LUFS, once (quality plan 2, F3: the film measured -25.8)", () => {
    const f = audioFilter([track(), track({ id: "bed", role: "music", gainDb: -17 })]) ?? "";
    expect(f.match(/loudnorm/gu)).toHaveLength(1);
    expect(LOUDNESS).toContain("loudnorm=I=-14:TP=-1.5:LRA=11");
    // loudnorm resamples to 192 kHz; the mix goes back to 48 kHz. Silence gives NaN, which aac refuses.
    expect(f.endsWith(`amix=inputs=2:normalize=0,${LOUDNESS}[a]`)).toBe(true);
    expect(LOUDNESS).toContain("aresample=48000");
    expect(LOUDNESS).toContain("isnan");
  });
});
