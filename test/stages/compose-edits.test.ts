import { describe, expect, test } from "bun:test";
import { buildTimeline, type ComposeBeat } from "@stages/compose/build.ts";
import { foldLog } from "@core/edits.ts";
import { namedShots } from "@shared/sub-shots.ts";
import { MOTION } from "@core/edits.ts";

/**
 * Edits are applied INSIDE the fold, not to the Timeline it produces.
 *
 * The cursor loop in build.ts is the only thing keeping shots, narration offsets and
 * caption cues aligned (`build.ts:30-75`). Lengthening a shot in the finished Timeline
 * would leave its audio and every later cue where they were, and the video would drift
 * out of sync. So `retime` and `cut` have to change the cursor, which means they belong
 * here.
 */
const beat = (index: number, over: Partial<ComposeBeat> = {}): ComposeBeat => ({
  index,
  text: `line ${index}`,
  audioAsset: `aud-${index}`,
  audioDurationMs: 2000,
  imageAsset: `img-${index}`,
  words: [
    { word: "one", startMs: 0, endMs: 500 },
    { word: "two", startMs: 500, endMs: 1000 },
  ],
  ...over,
});

const base = {
  canvas: { width: 1920, height: 1080, fps: 30 },
  beats: [beat(0), beat(1), beat(2)],
  assets: {
    "aud-0": "a0.wav", "aud-1": "a1.wav", "aud-2": "a2.wav",
    "img-0": "i0.png", "img-1": "i1.png", "img-2": "i2.png",
  },
};

// Edits name a beat's shot; since compose 1.2.0 a beat over 4 s is several moves, folded back here as the editor sees it.
const seg = (t: ReturnType<typeof buildTimeline>) => ({ ...t.segments[0]!, shots: namedShots(t.segments[0]!.shots) });

describe("no edits", () => {
  test("an empty document changes nothing at all", () => {
    const plain = buildTimeline(base);
    const edited = buildTimeline({ ...base, edits: foldLog([]) });
    expect(edited).toEqual(plain);
  });
});

describe("retime", () => {
  const edits = foldLog([{ op: "retime", shot: "shot-0001", seconds: 5 }]);

  test("sets the shot to the absolute duration asked for", () => {
    expect(seg(buildTimeline({ ...base, edits })).shots[1]?.durationMs).toBe(5000);
  });

  test("shifts every later shot by the same amount, so nothing overlaps", () => {
    const t = buildTimeline({ ...base, edits });
    expect(seg(t).shots[2]?.startMs).toBe(2000 + 5000);
  });

  test("moves the later narration track with it — the sync the fold exists to keep", () => {
    const t = buildTimeline({ ...base, edits });
    expect(t.audio[2]?.startMs).toBe(7000);
  });

  test("moves later caption cues too", () => {
    const plain = buildTimeline(base);
    const t = buildTimeline({ ...base, edits });
    const shift = 3000;
    expect(seg(t).captions.at(-1)!.startMs).toBe(seg(plain).captions.at(-1)!.startMs + shift);
  });

  test("the segment grows by the same amount", () => {
    expect(seg(buildTimeline({ ...base, edits })).durationMs).toBe(2000 + 5000 + 2000);
  });

  test("shortening below the narration is refused, because speech cannot be trimmed", () => {
    // AudioTrack has no in/out point, so a 2s clip in a 1s shot would run past it.
    expect(() => buildTimeline({
      ...base, edits: foldLog([{ op: "retime", shot: "shot-0001", seconds: 1 }]),
    })).toThrow(/narration/iu);
  });
});

describe("cut", () => {
  const edits = foldLog([{ op: "cut", shot: "shot-0001" }]);

  test("removes the shot, its audio and its cues together", () => {
    const t = buildTimeline({ ...base, edits });
    expect(seg(t).shots).toHaveLength(2);
    expect(t.audio).toHaveLength(2);
    expect(t.audio.map((a) => a.id)).toEqual(["nar-0000", "nar-0002"]);
  });

  test("closes the gap rather than leaving a hole", () => {
    const t = buildTimeline({ ...base, edits });
    expect(seg(t).shots[1]?.startMs).toBe(2000);
    expect(seg(t).durationMs).toBe(4000);
  });

  test("surviving shots keep their ids, so later edits still address them", () => {
    const t = buildTimeline({ ...base, edits });
    expect(seg(t).shots.map((s) => s.id)).toEqual(["shot-0000", "shot-0002"]);
  });

  test("cutting every shot is refused rather than producing an empty video", () => {
    expect(() => buildTimeline({
      ...base,
      edits: foldLog([0, 1, 2].map((i) => ({ op: "cut" as const, shot: `shot-000${i}` }))),
    })).toThrow();
  });
});

describe("motion", () => {
  test("replaces the generated Ken Burns pair with the named preset", () => {
    const edits = foldLog([{ op: "motion", shot: "shot-0000", preset: "zoomIn" }]);
    const t = buildTimeline({ ...base, edits });
    expect(seg(t).shots[0]?.from).toEqual(MOTION.zoomIn.from);
    expect(seg(t).shots[0]?.to).toEqual(MOTION.zoomIn.to);
  });

  test("leaves other shots on their generated motion", () => {
    const plain = buildTimeline(base);
    const t = buildTimeline({ ...base, edits: foldLog([{ op: "motion", shot: "shot-0000", preset: "still" }]) });
    expect(seg(t).shots[1]?.from).toEqual(seg(plain).shots[1]!.from);
  });
});

describe("level", () => {
  test("sets the gain on that beat's narration only", () => {
    const t = buildTimeline({ ...base, edits: foldLog([{ op: "level", shot: "shot-0002", gainDb: -6 }]) });
    expect(t.audio[2]?.gainDb).toBe(-6);
    expect(t.audio[0]?.gainDb).toBe(0);
  });
});

describe("caption", () => {
  test("replaces the nth cue inside that shot, counted locally", () => {
    const edits = foldLog([{ op: "caption", shot: "shot-0001", ordinal: 1, was: "two", text: "TWO" }]);
    const t = buildTimeline({ ...base, edits });
    // Shot 1's cues are the third and fourth overall; the ordinal is shot-local.
    expect(seg(t).captions[3]?.text).toBe("TWO");
    expect(seg(t).captions[1]?.text).toBe("two");
  });

  test("a stale edit is dropped, not applied to whatever is there now", () => {
    const edits = foldLog([{ op: "caption", shot: "shot-0001", ordinal: 1, was: "ZZZ", text: "TWO" }]);
    const t = buildTimeline({ ...base, edits });
    expect(seg(t).captions[3]?.text).toBe("two");
  });

  test("an ordinal past the end of the shot is ignored rather than throwing", () => {
    const edits = foldLog([{ op: "caption", shot: "shot-0001", ordinal: 99, was: "x", text: "y" }]);
    expect(() => buildTimeline({ ...base, edits })).not.toThrow();
  });
});

describe("edits for a shot that no longer exists", () => {
  test("are ignored, because beats renumber when the script changes", () => {
    const edits = foldLog([{ op: "retime", shot: "shot-0099", seconds: 9 }]);
    expect(() => buildTimeline({ ...base, edits })).not.toThrow();
    expect(seg(buildTimeline({ ...base, edits })).durationMs).toBe(6000);
  });
});
