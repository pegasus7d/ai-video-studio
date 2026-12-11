import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { timelineFromArtifact } from "@core/timeline-read.ts";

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
