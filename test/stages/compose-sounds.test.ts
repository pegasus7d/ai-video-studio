import { describe, expect, test } from "bun:test";
import type { TimelineV2 } from "@core/timeline.ts";
import { buildTimeline } from "@stages/compose/build.ts";
import { withSounds } from "@stages/compose/sounds.ts";
import { foldLog } from "@core/edits.ts";
import { audioFilter } from "@shared/audio-graph.ts";

/** Three shots of 5 s, with a lead-in of 0.3 s and a tail of 2 s. */
const film = (edits = foldLog([])) => buildTimeline({
  canvas: { width: 1080, height: 1920, fps: 24 }, leadInMs: 300, tailMs: 2000, edits,
  assets: { i: "i.png", a: "a.wav", s: "s.flac" },
  beats: [0, 1, 2].map((index) => ({ index, text: "t", imageAsset: "i", audioAsset: "a", audioDurationMs: 5000, words: [] })),
});
const sound = (more = {}) => ({ assetId: "s", durationMs: 1200, lufs: -30, loops: false, first: 1, last: 1, atMs: 0, gainDb: 0, ...more });
const laid = (more = {}, still = film(), say?: (m: string) => void) => (withSounds(still, still, [sound(more)], say) as TimelineV2).audio.filter((a) => a.role === "sfx");

describe("sounds in the film", () => {
  test("none, and the film is the very one it was", () => {
    const f = film();
    expect(withSounds(f, f, undefined)).toBe(f);
  });

  test("one heard once is at its second of its shot, as loud as every other", () => {
    expect(laid({ atMs: 1500 })).toMatchObject([{ startMs: 5300 + 1500, outMs: 1200, gainDb: 4 }]);
    expect(laid({ lufs: -20, gainDb: -3 })[0]?.gainDb).toBe(-9);
  });

  test("a loop fills its shots, each copy fading into the next, and stops with them", () => {
    const copies = laid({ loops: true, durationMs: 4000, first: 0, last: 1 });
    expect(copies.map((c) => [c.startMs, c.outMs])).toEqual([[0, 4000], [3000, 4000], [6000, 4000], [9000, 1300]]);
    for (const c of copies) expect(c).toMatchObject({ gainDb: -6, fadeInMs: Math.min(1000, c.outMs! / 2), fadeOutMs: Math.min(1000, c.outMs! / 2) });
  });

  test("a loop longer than its shot is cut to it", () => {
    expect(laid({ loops: true, durationMs: 20_000 })).toMatchObject([{ startMs: 5300, outMs: 5000 }]);
  });

  test("it does not play past the end of the film", () => {
    const [last] = laid({ first: 2, last: 2, atMs: 6500, durationMs: 4000 });
    expect(last!.startMs + last!.outMs!).toBe(17_300);
  });

  test("a longer shot moves the sounds after it, and a cut one takes its own away, and says so", () => {
    expect(laid({ first: 2, last: 2 }, film(foldLog([{ op: "retime", shot: "shot-0001", seconds: 8 }])))[0]?.startMs).toBe(13_300);
    const said: string[] = [];
    const still = film(foldLog([{ op: "cut", shot: "shot-0001" }]));
    expect(withSounds(still, still, [sound()], (m) => said.push(m))).toBe(still);
    expect(said).toEqual([expect.stringMatching(/shot 2 is not/u)]);
  });

  test("a sound later than its shot is left out, and says so", () => {
    const said: string[] = [];
    const still = film();
    expect(withSounds(still, still, [sound({ atMs: 9000 })], (m) => said.push(m))).toBe(still);
    expect(said).toEqual([expect.stringMatching(/over before 9 s/u)]);
  });

  test("they step back under the voice, as the music does", () => {
    const f = film();
    const graph = audioFilter((withSounds(f, f, [sound()]) as TimelineV2).audio) ?? "";
    expect(graph).toMatch(/\[d3\]amix=inputs=1:normalize=0\[bed\];\[bed\]\[keyed\]sidechaincompress/u);
  });
});
