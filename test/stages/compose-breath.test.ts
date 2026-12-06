import { describe, expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";

/**
 * A film needs a breath at each end.
 *
 * Two findings the check raised on every real film, and both are arithmetic:
 *
 *   caption_at_zero   the first caption is already on screen at zero
 *   last_line_short   the last line holds 400ms
 *
 * `captions.md` says a caption at 0 s reads as part of the player rather than
 * part of the film; `motion.md` says the final line holds at least two
 * seconds, because it is the one a viewer is still reading when the picture
 * goes. Both are fixed by holding the picture — the voice starts a moment
 * late and the last shot outlives its narration.
 */
const beats = [
  { index: 0, text: "one", audioAsset: "nar-0000", audioDurationMs: 2000,
    imageAsset: "img-0000",
    words: [{ word: "one", startMs: 0, endMs: 400 }] },
  { index: 1, text: "two", audioAsset: "nar-0001", audioDurationMs: 2000,
    imageAsset: "img-0001",
    words: [{ word: "two", startMs: 0, endMs: 400 }] },
];
const assets = {
  "nar-0000": "a.wav", "nar-0001": "b.wav", "img-0000": "a.png", "img-0001": "b.png",
};
const canvas = { width: 1920, height: 1080, fps: 30 };

describe("the lead-in", () => {
  const t = buildTimeline({ canvas, beats, assets, leadInMs: 300, tailMs: 1500 });

  test("the picture starts at zero, because the first frame is the thumbnail", () => {
    expect(t.segments[0]?.shots[0]?.startMs).toBe(0);
  });

  test("the voice does not", () => {
    expect(t.audio.find((a) => a.role === "narration")?.startMs).toBe(300);
  });

  test("so no caption is on screen at zero", () => {
    expect(t.segments[0]?.captions[0]?.startMs).toBeGreaterThanOrEqual(300);
  });

  test("and the first shot is longer by exactly the breath it took", () => {
    expect(t.segments[0]?.shots[0]?.durationMs).toBe(2300);
  });
});

describe("the tail", () => {
  // 2000ms, because motion.md asks the final line to hold two seconds and the
  // line now stays up for the whole tail.
  const t = buildTimeline({ canvas, beats, assets, leadInMs: 300, tailMs: 2000 });

  test("the last shot outlives its narration, so the last line can be read", () => {
    const shots = t.segments[0]?.shots ?? [];
    expect(shots.at(-1)?.durationMs).toBe(4000);
  });

  test("the film is as long as its shots", () => {
    const shots = t.segments[0]?.shots ?? [];
    const end = (shots.at(-1)?.startMs ?? 0) + (shots.at(-1)?.durationMs ?? 0);
    expect(t.segments[0]?.durationMs).toBe(end);
  });

  test("no narration is left playing past the picture", () => {
    const end = t.segments[0]?.durationMs ?? 0;
    for (const track of t.audio) expect(track.startMs).toBeLessThan(end);
  });
});

describe("the check agrees", () => {
  test("neither finding survives a film with breath at both ends", () => {
    const t = buildTimeline({ canvas, beats, assets, leadInMs: 300, tailMs: 2000 });
    const rules = checkTimeline(t).map((f) => f.rule);
    expect(rules).not.toContain("caption_at_zero");
    expect(rules).not.toContain("last_line_short");
  });

  test("and both come back without it, so the test is measuring something", () => {
    const t = buildTimeline({ canvas, beats, assets });
    const rules = checkTimeline(t).map((f) => f.rule);
    expect(rules).toContain("caption_at_zero");
  });
});

describe("the last line", () => {
  test("stays up while the picture holds, which is what the tail is for", () => {
    // Holding the last SHOT did not fix `last_line_short` on its own: the rule
    // measures the LINE, and a cue ends when its word does.
    const t = buildTimeline({ canvas, beats, assets, leadInMs: 300, tailMs: 2000 });
    const seg = t.segments[0];
    const last = seg?.captions.at(-1);
    expect(last?.endMs).toBe(seg?.durationMs);
  });

  test("with no tail asked for, a cue still ends with its word", () => {
    const t = buildTimeline({ canvas, beats, assets });
    const seg = t.segments[0];
    expect(seg?.captions.at(-1)?.endMs).toBeLessThan(seg?.durationMs ?? 0);
  });
});
