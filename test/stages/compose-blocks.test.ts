import { describe, expect, test } from "bun:test";
import { buildTimeline, type ComposeBeat } from "@stages/compose/build.ts";
import { foldLog, type EditOp } from "@core/edits.ts";
import { requirements } from "@core/timeline-upgrade.ts";
import { withBlocks } from "@shared/overlays.ts";

/**
 * Blocks reach the film here (ADR 0022): a film with no block op is the v1 it always
 * was — the `ir-compat` gate — and one with a block becomes a v2 with the block as an
 * overlay, in film time, after retime and cut have moved the cursor.
 */
const beat = (index: number): ComposeBeat => ({
  index, text: `line ${index}`, audioAsset: `aud-${index}`, audioDurationMs: 3000, imageAsset: `img-${index}`,
  words: [{ word: "one", startMs: 0, endMs: 500 }],
});
const input = { canvas: { width: 1920, height: 1080, fps: 30 }, beats: [beat(0), beat(1), beat(2)],
  assets: Object.fromEntries([0, 1, 2].flatMap((i) => [[`aud-${i}`, `a${i}.wav`], [`img-${i}`, `i${i}.png`]])) };
const film = (log: EditOp[]) => {
  const edits = foldLog(log);
  return withBlocks(buildTimeline({ ...input, edits }), edits);
};
const overlays = (t: ReturnType<typeof film>) => (t.version === 2 ? t.segments[0]?.overlays ?? [] : []);

describe("withBlocks", () => {
  test("no block op: the very same v1", () => {
    const v1 = buildTimeline(input);
    expect(withBlocks(v1, foldLog([]))).toBe(v1);
  });

  test("an overlay becomes a block element in film time, and the film says it needs blocks", () => {
    const t = film([{ op: "overlay", block: "stat-counter", at: 2, seconds: 4, params: { value: 12 } }]);
    expect(t.version).toBe(2);
    expect(requirements(t).has("blocks")).toBe(true);
    expect(overlays(t)).toMatchObject([{ kind: "block", blockId: "stat-counter", startMs: 2000, durationMs: 4000, params: { value: 12 } }]);
  });

  test("a title rides its shot, after a cut has moved it, clipped to the block's longest run", () => {
    const t = film([
      { op: "retime", shot: "shot-0002", seconds: 14 },
      { op: "cut", shot: "shot-0000" },
      { op: "title", shot: "shot-0002", text: "The summit", as: "title-card" },
    ]);
    // shot-0001 now starts the film; shot-0002 follows it at 3 s and runs 14 s; title-card runs at most 10 s.
    expect(overlays(t)).toMatchObject([{ blockId: "title-card", startMs: 3000, durationMs: 10000, params: { title: "The summit" } }]);
  });

  test("a stale overlay past the end of a film that got shorter is dropped; one across the end is clipped", () => {
    const t = film([
      { op: "overlay", block: "quote", at: 1, seconds: 7, params: {} },
      { op: "overlay", block: "quote", at: 7, seconds: 1.5, params: {} },
      { op: "cut", shot: "shot-0002" },
    ]);
    expect(overlays(t).map((e) => [e.startMs, e.durationMs])).toEqual([[1000, 5000]]);
  });

  test("a title for a shot that no longer exists is dropped, not guessed", () => {
    const edits = foldLog([{ op: "title", shot: "shot-0007", text: "Gone", as: "title-card" }]);
    const v1 = buildTimeline({ ...input, edits });
    expect(withBlocks(v1, edits)).toBe(v1);
  });
});
