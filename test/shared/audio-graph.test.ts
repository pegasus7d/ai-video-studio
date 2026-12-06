import { describe, expect, test } from "bun:test";
import { audioFilter } from "@shared/audio-graph.ts";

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
});
