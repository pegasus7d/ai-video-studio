import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline, type RunResult } from "@pipeline/run.ts";
import { parseTimeline } from "@core/timeline.ts";

/**
 * The whole pipeline, mock providers only — no models, no ffmpeg, so this runs anywhere
 * CI does. It asserts the SHAPE of a run rather than bytes: paths carry a temp directory
 * and content hashes, neither of which is stable, but unit counts, beat text and the
 * timeline's structure are.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-e2e-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Expected {
  readonly stages: Record<string, number>;
  readonly beats: string[];
  readonly timeline: {
    readonly shots: number;
    readonly audioTracks: number;
    readonly cues: number;
    readonly durationMs: number;
  };
}

const expected = JSON.parse(
  readFileSync(resolve("fixtures/demo/expected.json"), "utf8"),
) as Expected;

let result: RunResult;
let db: Db;

beforeAll(async () => {
  db = createDb(join(dir, "manifest.db"));
  result = await runPipeline({
    db,
    profile: await loadProfile("profiles/mock.yaml"),
    format: await loadFormat("formats/demo.yaml"),
    projectId: "e2e",
    runId: "run_e2e",
    workDir: join(dir, "work"),
    artifactsDir: join(dir, "artifacts"),
    seed: 0,
    topic: "The last climb of Mallory and Irvine",
    targetMinutes: 1,
  });
});

const outOf = (stage: string, i = 0): Record<string, unknown> =>
  (result.artifacts.get(stage)?.[i]?.out ?? {}) as Record<string, unknown>;

describe("avs run fixtures/demo --profile mock", () => {
  test("completes with no failed units", () => {
    expect(result.failed).toEqual([]);
  });

  test("produces the expected number of artifacts per stage", () => {
    const counts = Object.fromEntries(
      [...result.artifacts].map(([stage, rows]) => [stage, rows.length]),
    );
    expect(counts).toEqual(expected.stages);
  });

  test("the beat split is unchanged — a wording change here changes every downstream unit", () => {
    const beats = outOf("beats")["beats"] as { text: string }[];
    expect(beats.map((b) => b.text)).toEqual(expected.beats);
  });

  test("every artifact is content-addressed and recorded as ok", () => {
    for (const [, rows] of result.artifacts) {
      for (const row of rows) {
        expect(row.status).toBe("ok");
        expect(row.id).toMatch(/^[0-9a-f]{64}$/);
        expect(row.inputHash).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });

  test("downstream artifacts record their upstream as parents — the Merkle chain", () => {
    const tts = result.artifacts.get("tts")?.[0];
    const beatsId = result.artifacts.get("beats")?.[0]?.id;
    expect(beatsId).toBeDefined();
    expect(tts?.parents).toContain(beatsId);
  });

  test("the timeline validates and has the expected structure", () => {
    const timeline = parseTimeline(outOf("compose")["timeline"]);
    expect(timeline.segments).toHaveLength(1);
    expect(timeline.segments[0]?.shots).toHaveLength(expected.timeline.shots);
    expect(timeline.audio).toHaveLength(expected.timeline.audioTracks);
    expect(timeline.segments[0]?.captions.length).toBe(expected.timeline.cues);
    expect(timeline.canvas).toEqual({ width: 960, height: 540, fps: 24 });
  });

  test("shots tile the segment with no gap or overlap", () => {
    const segment = parseTimeline(outOf("compose")["timeline"]).segments[0];
    let cursor = 0;
    for (const shot of segment?.shots ?? []) {
      expect(shot.startMs).toBe(cursor);
      cursor += shot.durationMs;
    }
    expect(cursor).toBe(expected.timeline.durationMs);
    expect(segment?.durationMs).toBe(expected.timeline.durationMs);
  });

  test("a second run reuses everything — resume is the default, not a flag", async () => {
    const again = await runPipeline({
      db,
      profile: await loadProfile("profiles/mock.yaml"),
      format: await loadFormat("formats/demo.yaml"),
      projectId: "e2e", runId: "run_e2e_2",
      workDir: join(dir, "work2"), artifactsDir: join(dir, "artifacts"),
      seed: 0, topic: "The last climb of Mallory and Irvine", targetMinutes: 1,
    });
    expect(again.failed).toEqual([]);
    const firstIds = [...result.artifacts].flatMap(([, r]) => r.map((a) => a.id)).sort();
    const againIds = [...again.artifacts].flatMap(([, r]) => r.map((a) => a.id)).sort();
    expect(againIds).toEqual(firstIds);
  });

  test("changing the seed invalidates the run — the content address includes it", async () => {
    const reseeded = await runPipeline({
      db,
      profile: await loadProfile("profiles/mock.yaml"),
      format: await loadFormat("formats/demo.yaml"),
      projectId: "e2e", runId: "run_e2e_3",
      workDir: join(dir, "work3"), artifactsDir: join(dir, "artifacts"),
      seed: 99, topic: "The last climb of Mallory and Irvine", targetMinutes: 1,
    });
    const before = result.artifacts.get("image")?.map((a) => a.id) ?? [];
    const after = reseeded.artifacts.get("image")?.map((a) => a.id) ?? [];
    expect(after).not.toEqual(before);
  });
});
