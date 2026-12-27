import { describe, expect, test } from "bun:test";
import type { ClipOp, ClipOpInput } from "@core/clip-ops.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { buildFootage } from "@stages/compose/footage.ts";

/** Music under joined clips: only when asked for, to the end of the film as edited, and out of the way of the words. */
const canvas = { width: 320, height: 180, fps: 30 };
const word = (word: string, startMs: number, endMs: number) => ({ word, startMs, endMs });
const clips = [
  { assetId: "clip-0000", durationMs: 2000, hasAudio: true },
  { assetId: "clip-0001", durationMs: 1500, hasAudio: false },
];
const assets = { "clip-0000": "ingest/a.mp4", "clip-0001": "ingest/b.mp4" };

describe("music under a footage film", () => {
  const bed = { assetId: "bed", gainDb: -17 };
  const withBed = (clipOps: ClipOpInput[]) => buildFootage({ canvas, clips, assets: { ...assets, bed: "music/bed.wav" }, bed, clipOps: clipOps as ClipOp[] });
  const music = (t: TimelineV2) => t.audio.filter((a) => a.role === "music");

  test("one track to the film's end as edited, faded out there", () => {
    const t = withBed([{ op: "music", on: true }, { op: "trim", clip: "clip-0000", edge: "end", toMs: 1500 }]);
    expect(music(t)).toEqual([expect.objectContaining({ assetId: "bed", startMs: 0, inMs: 0, outMs: 3000, gainDb: -7, fadeOutMs: 1500, duck: [] })]);
    expect(() => TimelineV2.parse(t)).not.toThrow();
  });

  test("at the level asked for; the last word wins; no music op, no music", () => {
    expect(music(withBed([{ op: "music", on: true, gainDb: -6 }]))[0]?.gainDb).toBe(-13);
    expect(music(withBed([{ op: "music", on: true }, { op: "music", on: false }]))).toEqual([]);
    expect(music(withBed([]))).toEqual([]);
  });

  test("a new level keeps the mood and the rest of what was asked before", () => {
    expect(music(withBed([{ op: "music", on: true, gainDb: 6 }, { op: "music", on: true, mood: "sad" }]))[0]?.gainDb).toBe(-1);
  });

  test("it steps back where somebody is heard speaking, wherever the edit put the words", () => {
    const talk = [{ ...clips[0]!, words: [word("Pim,", 500, 700), word("watch", 900, 1100)] }, { ...clips[1]!, hasAudio: true, words: [word("Yes!", 200, 600)] }];
    const at = (clipOps: ClipOpInput[]) => music(buildFootage({ canvas, clips: talk, assets: { ...assets, bed: "b.wav" }, bed, clipOps: [{ op: "music", on: true }, ...clipOps] as ClipOp[] }))[0]?.duck;
    expect(at([])).toEqual([{ startMs: 500, endMs: 1100 }, { startMs: 2200, endMs: 2600 }]);
    expect(at([{ op: "trim", clip: "clip-0000", edge: "start", toMs: 800 }])).toEqual([{ startMs: 100, endMs: 300 }, { startMs: 1400, endMs: 1800 }]);
    expect(at([{ op: "audio", clip: "clip-0001", keep: false }])).toEqual([{ startMs: 500, endMs: 1100 }]);
  });
});
