import { describe, expect, test } from "bun:test";
import { buildTimeline, type ComposeBeat, type ComposeInput } from "@stages/compose/build.ts";
import { withCharacter } from "@stages/compose/character.ts";

/**
 * A character film is the still film plus one character overlay: each beat's mouth
 * track moved to where its narration plays, and the gesture the shot designer named
 * started on that beat's cue word. A film with no lipsync is untouched — the
 * `ir-compat` promise.
 */
const beat = (index: number, over: Partial<ComposeBeat> = {}): ComposeBeat => ({
  index, text: `beat ${index}`, audioAsset: `nar-${index}`, audioDurationMs: 1000, imageAsset: `img-${index}`,
  words: [{ word: "a", startMs: 0, endMs: 200 }, { word: "mountain", startMs: 300, endMs: 800 }],
  ...over,
});
const input = (over: Partial<ComposeInput> = {}): ComposeInput => ({
  canvas: { width: 640, height: 360, fps: 30 }, leadInMs: 300, assets: { "nar-0": "0.wav", "nar-1": "1.wav", "img-0": "0.png", "img-1": "1.png" },
  beats: [
    beat(0, { mouth: [[0, 0], [100, 2], [500, 0]] }),
    beat(1, { mouth: [[0, 3], [900, 0]], gesture: "wave" }),
  ],
  character: "pip",
  ...over,
});
const character = (i: ComposeInput) => {
  const t = withCharacter(buildTimeline(i), i);
  if (t.version !== 2) throw new Error("expected v2");
  const e = t.segments[0]!.overlays.find((o) => o.kind === "character");
  if (e?.kind !== "character") throw new Error("no character overlay");
  return { t, e };
};

describe("withCharacter", () => {
  test("no character named: the film is the v1 it was, the same object", () => {
    const i = input({ character: undefined });
    const still = buildTimeline(i);
    expect(withCharacter(still, i)).toBe(still);
  });

  test("one character over the whole film", () => {
    const { t, e } = character(input());
    expect(e.characterId).toBe("pip");
    expect([e.startMs, e.durationMs]).toEqual([0, t.segments[0]!.durationMs]);
  });

  test("each beat's mouth plays where its narration does", () => {
    const { e } = character(input());
    // Beat 0's voice starts after the 300 ms lead-in; beat 1 follows its 1300 ms shot.
    expect(e.mouth).toEqual([[0, 0], [400, 2], [800, 0], [1300, 3], [2200, 0]]);
  });

  test("a gesture starts on its beat's cue word, the first word of four letters or more", () => {
    const { e } = character(input());
    expect(e.gestures).toEqual([{ atMs: 1300 + 300, name: "wave" }]);
  });

  test("a cut beat takes its mouth and its gesture with it", () => {
    const { e } = character(input({ edits: { shots: { "shot-0001": { cut: true } }, captions: {} } as never }));
    expect(e.gestures).toEqual([]);
    expect(e.mouth.every(([ms]) => ms < 1300)).toBe(true);
  });
});
