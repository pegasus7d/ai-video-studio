import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filmFromArtifact, timelineFromArtifact } from "@core/timeline-read.ts";
import { TimelineV1 } from "@core/timeline.ts";
import { withBlocks } from "@shared/overlays.ts";

/**
 * One way to get the Timeline of a run.
 *
 * There were three copies of this — `api/chat.ts`, `api/editor.ts` and
 * `cli/check-film-command.ts` — and they did not agree: the two in `api/` read only
 * `out.timeline`, so a run whose compose recorded a PATH instead looked to the chat
 * like a run with no film at all. Every "I cannot see this one" bug in this project
 * has had that shape.
 */
const timeline = {
  version: 1,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: {},
  segments: [{
    id: "seg-0000", kind: "body", startMs: 0, durationMs: 1000,
    shots: [], captions: [],
  }],
  audio: [],
};

describe("wherever compose put it", () => {
  test("reads a timeline recorded inline", () => {
    expect(timelineFromArtifact({ timeline })?.segments[0]?.durationMs).toBe(1000);
  });

  test("reads a timeline recorded as a path — the case api/ used to miss", () => {
    const dir = mkdtempSync(join(tmpdir(), "tl-"));
    const path = join(dir, "timeline.json");
    writeFileSync(path, JSON.stringify(timeline));
    expect(timelineFromArtifact({ timelinePath: path })?.segments[0]?.durationMs).toBe(1000);
  });

  test("a path that is gone is undefined, not a crash", () => {
    expect(timelineFromArtifact({ timelinePath: "/no/such/timeline.json" })).toBeUndefined();
  });

  test("no compose output at all is undefined", () => {
    expect(timelineFromArtifact(null)).toBeUndefined();
    expect(timelineFromArtifact({})).toBeUndefined();
  });

  test("something that is not a timeline refuses rather than returning half of one", () => {
    expect(() => timelineFromArtifact({ timeline: { version: 2 } })).toThrow();
  });
});

/**
 * A film with blocks over it (ADR 0022). Its base track is still the film every reader
 * is written against — shots, words, timing — so an edit after an `overlay` is still
 * possible; the whole film, blocks and all, is what the pixel check and the sheets draw.
 */
describe("a film with blocks over it", () => {
  const still = { version: 1, canvas: { width: 1920, height: 1080, fps: 30 }, assets: { i: "i.png" },
    segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 4000, captions: [],
      shots: [{ id: "shot-0000", assetId: "i", startMs: 0, durationMs: 4000, from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } }] }],
    audio: [] };
  const v2 = withBlocks(TimelineV1.parse(still), { shots: {}, captions: {}, overlays: [{ block: "quote", at: 0, seconds: 3, params: {} }] });

  test("reads as its base track, the same v1 the film was without them", () => {
    expect(timelineFromArtifact({ timeline: v2 })).toEqual(TimelineV1.parse(still));
  });

  test("the whole film keeps its blocks", () => {
    const film = filmFromArtifact({ timeline: v2 });
    expect(film?.version === 2 ? film.segments[0]?.overlays.map((e) => e.kind) : []).toEqual(["block"]);
  });

  test("anything else v1 cannot say still refuses, by name", () => {
    const text = { id: "t", kind: "text", text: "Hi", role: "title", startMs: 0, durationMs: 1000, z: 1, frame: { x: 0, y: 0, w: 1, h: 1 } };
    const withText = { ...v2, segments: v2.segments.map((s) => ({ ...s, overlays: [text] })) };
    expect(() => timelineFromArtifact({ timeline: withText })).toThrow(/elements/u);
  });
});
