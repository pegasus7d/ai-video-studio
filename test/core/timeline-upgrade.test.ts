import { describe, expect, test } from "bun:test";
import { TimelineV1, parseTimeline } from "@core/timeline.ts";
import { downgrade, requirements, upgrade } from "@core/timeline-upgrade.ts";

/**
 * upgrade() is the compatibility proof of ADR 0017: a v1 film, lifted into v2, needs
 * nothing the still renderer lacks. downgrade() is its inverse on exactly that set,
 * and is how ffmpeg renders a v2 that asks for nothing new.
 */
const rect = { x: 0, y: 0, w: 1, h: 1 };
const v1 = TimelineV1.parse({
  version: 1,
  canvas: { width: 640, height: 360, fps: 30 },
  assets: { "img-0": "a.png", "img-1": "b.png", "nar-0": "n.wav", bed: "bed.wav" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [
      { id: "shot-0000", assetId: "img-0", startMs: 0, durationMs: 2000, from: rect, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
      { id: "shot-0001", assetId: "img-1", startMs: 2000, durationMs: 2000, from: rect, to: rect },
    ],
    captions: [{ text: "one", startMs: 300, endMs: 700 }, { text: "two", startMs: 700, endMs: 1100 }],
  }],
  audio: [
    { id: "nar-0", assetId: "nar-0", role: "narration", startMs: 300, gainDb: 0 },
    { id: "bed", assetId: "bed", role: "music", startMs: 0, gainDb: -18 },
  ],
});

describe("upgrade(v1)", () => {
  test("needs nothing", () => {
    expect([...requirements(upgrade(v1))]).toEqual([]);
  });

  test("a v1 shot becomes one full-frame image element carrying its Ken Burns pair", () => {
    const shot = upgrade(v1).segments[0]?.shots[0];
    expect(shot?.transitionIn.kind).toBe("cut");
    expect(shot?.elements).toEqual([{
      id: "shot-0000-img", kind: "image", assetId: "img-0", startMs: 0, durationMs: 2000,
      z: 0, frame: rect, motion: [], fit: "cover",
      kenBurns: { from: rect, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
    }]);
  });

  test("captions become one plain track over the same cues; audio gains an in-point of 0", () => {
    const t = upgrade(v1);
    expect(t.segments[0]?.captions.style).toBe("plain");
    expect(t.segments[0]?.captions.cues).toEqual(v1.segments[0]?.captions ?? []);
    expect(t.audio.map((a) => [a.inMs, a.outMs])).toEqual([[0, undefined], [0, undefined]]);
  });

  test("what it returns is a valid v2, and the union reads it as one", () => {
    expect(parseTimeline(upgrade(v1)).version).toBe(2);
  });

  test("is the identity on a v2", () => {
    const t = upgrade(v1);
    expect(upgrade(t)).toBe(t);
  });
});

describe("downgrade", () => {
  test("undoes upgrade exactly", () => {
    expect(downgrade(upgrade(v1))).toEqual(v1);
  });

  test("refuses a v2 that needs something, naming what", () => {
    const t = upgrade(v1);
    const shots = t.segments[0]?.shots ?? [];
    const second = shots[1];
    if (second === undefined) throw new Error("fixture");
    const faded = { ...t, segments: [{ ...t.segments[0]!, shots: [shots[0]!, { ...second, transitionIn: { kind: "crossfade" as const, durationMs: 400 } }] }] };
    expect([...requirements(faded)]).toEqual(["transitions"]);
    expect(() => downgrade(faded)).toThrow(/transitions/u);
  });
});
