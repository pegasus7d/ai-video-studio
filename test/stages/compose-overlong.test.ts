import { describe, expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { MAX_MOVE_MS } from "@shared/sub-shots.ts";
import { shotFacts } from "@shared/shot-facts.ts";
import { checkOp } from "@shared/edit-check.ts";

/**
 * run_mxkeuevl: five supplied photos, 58 s, and shot-0003 held ONE image for 12.2 s
 * with one 27% Ken Burns pull. The owner watched it and said "animation did not
 * happen". Compose raised P0 shot_overlong and shipped it anyway. An overlong shot is
 * now several moves over the same picture — push to what is in it, pan, pull out —
 * with the voice and the captions exactly where they were.
 */
const canvas = { width: 1920, height: 1080, fps: 30 };
const beat = (index: number, ms: number) => ({
  index, text: "t", audioAsset: `nar-${index}`, audioDurationMs: ms, imageAsset: `img-${index}`,
  words: [{ word: "first", startMs: 0, endMs: 600 }, { word: "middle", startMs: Math.round(ms / 2), endMs: Math.round(ms / 2) + 500 }, { word: "last", startMs: ms - 700, endMs: ms - 100 }],
});
const assets = { "nar-0": "a.wav", "img-0": "a.png", "nar-1": "b.wav", "img-1": "b.png", "nar-2": "c.wav", "img-2": "c.png" };
// The run's shape: a short beat, the 12.2 s one, a short beat.
const input = { canvas, assets, beats: [beat(0, 5300), beat(1, 12_200), beat(2, 5500)], seed: 0 };
const shots = (t: ReturnType<typeof buildTimeline>) => t.segments[0]!.shots;
const film = buildTimeline(input);

describe("an overlong shot becomes several moves over the same picture", () => {
  test("no picture move runs longer than ~4 s, and the 12.2 s beat is all img-1", () => {
    const of1 = shots(film).filter((s) => s.assetId === "img-1");
    expect(of1.length).toBeGreaterThanOrEqual(3);
    for (const s of of1) expect(s.durationMs).toBeLessThanOrEqual(MAX_MOVE_MS);
    expect(of1.reduce((n, s) => n + s.durationMs, 0)).toBe(12_200);
  });

  test("the first sub-shot keeps the beat's id, so an edit still finds it", () => {
    const ids = shots(film).filter((s) => s.assetId === "img-1").map((s) => s.id);
    expect(ids[0]).toBe("shot-0001");
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("the moves are different, and continuous: each starts where the last ended", () => {
    const of1 = shots(film).filter((s) => s.assetId === "img-1");
    expect(new Set(of1.map((s) => JSON.stringify([s.from, s.to]))).size).toBe(of1.length);
    for (let k = 1; k < of1.length; k++) expect(of1[k]!.from).toEqual(of1[k - 1]!.to);
  });

  test("there is a push in, a lateral pan and a pull back to wide", () => {
    const of1 = shots(film).filter((s) => s.assetId === "img-1");
    expect(of1.some((s) => s.to.w < s.from.w)).toBe(true);
    expect(of1.some((s) => s.to.w === s.from.w && s.to.x !== s.from.x)).toBe(true);
    expect(of1.some((s) => s.to.w > s.from.w)).toBe(true);
  });

  test("narration and captions are untouched", () => {
    const one = buildTimeline({ ...input, beats: [beat(0, 5300), beat(1, 8000), beat(2, 5500)] });
    expect(film.audio[0]).toEqual(one.audio[0]);
    const cues = film.segments[0]!.captions.map((c) => c.text);
    expect(cues).toEqual(["first", "middle", "last", "first", "middle", "last", "first", "middle", "last"]);
    expect(film.segments[0]!.durationMs).toBe(5300 + 12_200 + 5500);
  });

  test("the film check no longer finds shot_overlong, nor a lurch or an invisible move", () => {
    const rules = checkTimeline(film).map((f) => f.rule);
    expect(rules).not.toContain("shot_overlong");
    expect(rules).not.toContain("move_lurch");
    expect(rules).not.toContain("move_imperceptible");
    expect(rules).not.toContain("dead_stretch");
  });

  test("the same seed is the same film; another seed moves differently", () => {
    expect(buildTimeline(input)).toEqual(film);
    const other = shots(buildTimeline({ ...input, seed: 1 })).filter((s) => s.assetId === "img-1");
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(shots(film).filter((s) => s.assetId === "img-1")));
  });

  test("no picture sits on one move past ~4 s, in ANY shot: the 5.3 s and 5.5 s beats split too (owner, 2026-12-12)", () => {
    for (const s of shots(film)) expect(s.durationMs).toBeLessThanOrEqual(MAX_MOVE_MS);
    expect(shots(film).filter((s) => s.assetId === "img-0").map((s) => s.id)).toEqual(["shot-0000", "shot-0000-m1"]);
  });

  test("a shot of 4 s or less is one move, as it always was", () => {
    const short = buildTimeline({ ...input, beats: [beat(0, 4000), beat(1, 3000)] });
    expect(shots(short).map((s) => s.id)).toEqual(["shot-0000", "shot-0001"]);
  });

  test("the push goes to the region of interest it is given", () => {
    const topLeft = shots(buildTimeline(input, { "img-1": { x: 0.1, y: 0.1 } })).filter((s) => s.assetId === "img-1");
    const bottomRight = shots(buildTimeline(input, { "img-1": { x: 0.9, y: 0.9 } })).filter((s) => s.assetId === "img-1");
    const rects = (ss: typeof topLeft) => ss.flatMap((s) => [s.from, s.to]).filter((r) => r.w < 1);
    expect(rects(topLeft).some((r) => r.x === 0 && r.y === 0)).toBe(true);
    expect(rects(bottomRight).some((r) => Math.abs(r.x + r.w - 1) < 1e-9 && Math.abs(r.y + r.h - 1) < 1e-9)).toBe(true);
    // And the camera never visits the opposite corner of where the subject is.
    expect(rects(topLeft).some((r) => r.x > 0 && r.y > 0)).toBe(false);
  });

  test("an explicit move from an edit is respected, not split", () => {
    const motion = { from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } };
    const edits = { shots: { "shot-0001": motion }, captions: {} };
    const of1 = shots(buildTimeline({ ...input, edits })).filter((s) => s.assetId === "img-1");
    expect(of1).toHaveLength(1);
  });

  test("the editor still sees one shot per beat, as long as its narration", () => {
    const facts = shotFacts(film);
    expect(facts.map((f) => [f.id, f.durationMs])).toEqual([["shot-0000", 5300], ["shot-0001", 12_200], ["shot-0002", 5500]]);
    expect(facts[1]!.cues).toEqual(["first", "middle", "last"]);
    // A 3 s move is not the shot: retiming the beat below its narration is still refused.
    expect(checkOp({ op: "retime", shot: "shot-0001", seconds: 8 }, facts)?.code).toBeDefined();
  });
});
