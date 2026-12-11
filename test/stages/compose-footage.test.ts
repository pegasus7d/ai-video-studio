import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { runPipeline, type RunResult } from "@pipeline/run.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * A footage project (plan 07 §4.4): clips and no topic. The clips go end to end on
 * the base track, each keeping its own sound as a linked source track — a profile,
 * not a code path, so script, beats, tts, stt and image are simply routed to none.
 */
const canvas = { width: 320, height: 180, fps: 30 };
const clips = [
  { assetId: "clip-0000", durationMs: 2000, hasAudio: true },
  { assetId: "clip-0001", durationMs: 1500, hasAudio: false },
];
const assets = { "clip-0000": "ingest/a.mp4", "clip-0001": "ingest/b.mp4" };

describe("the footage fold", () => {
  const t = buildFootage({ canvas, clips, assets });

  test("lays the clips end to end on the base track, one video each, full frame", () => {
    const shots = t.segments[0]!.shots;
    expect(shots.map((s) => [s.startMs, s.durationMs])).toEqual([[0, 2000], [2000, 1500]]);
    expect(shots.map((s) => s.elements[0]?.kind)).toEqual(["video", "video"]);
    expect(t.segments[0]!.durationMs).toBe(3500);
  });

  test("a clip with sound keeps it, linked under it; a silent one has no track", () => {
    expect(t.audio).toEqual([expect.objectContaining({
      role: "source", assetId: "clip-0000", startMs: 0, inMs: 0, outMs: 2000, linkId: "clip-0000-v" })]);
    expect(t.segments[0]!.shots[1]!.elements[0]).toMatchObject({ keepAudio: false });
  });

  test("is a Timeline v2 the parse accepts, linked audio and all", () => {
    expect(() => TimelineV2.parse(t)).not.toThrow();
  });
});

const dir = mkdtempSync(join(tmpdir(), "avs-footage-run-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
let result: RunResult;
beforeAll(async () => {
  const { path: ffmpeg } = await resolveFfmpeg();
  mkdirSync(join(dir, "fixture", "video"), { recursive: true });
  for (const [name, seconds] of [["a-first.mp4", 2], ["b-second.mov", 1]] as const) {
    await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", `testsrc=s=160x90:r=30:d=${seconds}`, "-f", "lavfi", "-i", `sine=d=${seconds}`,
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", join(dir, "fixture", "video", name)]);
  }
  const profile = await loadProfile("profiles/footage.yaml");
  profile.route["render"] = ["mock/render"];
  result = await runPipeline({
    db: createDb(join(dir, "manifest.db")), profile, format: await loadFormat("formats/demo.yaml"),
    projectId: "footage", runId: "run_footage", workDir: join(dir, "work"), artifactsDir: join(dir, "artifacts"),
    seed: 0, topic: "", targetMinutes: 1, fixtureDir: join(dir, "fixture"),
  });
}, 60_000);

describe("a footage run, end to end", () => {
  test("ingests each clip in the fixture's video folder, in name order, and fails nothing", () => {
    expect(result.failed).toEqual([]);
    expect(result.artifacts.get("ingest")?.map((a) => a.unitId)).toEqual(["ingest-0000", "ingest-0001"]);
    expect(result.artifacts.get("beats")).toBeUndefined();
  });

  test("compose makes a v2 of the two clips, ~3 s, each with its sound", () => {
    const t = TimelineV2.parse((result.artifacts.get("compose")?.[0]?.out as { timeline: unknown }).timeline);
    expect(t.segments[0]!.shots).toHaveLength(2);
    expect(t.segments[0]!.durationMs).toBeGreaterThan(2900);
    expect(t.audio.map((a) => a.role)).toEqual(["source", "source"]);
  });
});
