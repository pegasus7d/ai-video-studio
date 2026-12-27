import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { Edits } from "@core/edits.ts";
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
  profile.route["transcribe"] = ["mock/transcribe"];
  profile.route["music"] = ["ffmpeg/bed"];
  const format = await loadFormat("formats/demo.yaml");
  const run = (runId: string, edits?: Edits, fixtureDir = join(dir, "fixture")) => runPipeline({
    db: createDb(join(dir, "manifest.db")), profile, format,
    projectId: "footage", runId, workDir: join(dir, "work", runId), artifactsDir: join(dir, "artifacts"),
    seed: 0, topic: "", targetMinutes: 1, fixtureDir, ...(edits === undefined ? {} : { edits }),
  });
  result = await run("run_footage");
  await Bun.write(join(dir, "ordered", "video", "order.txt"), "b-second.mov\na-first.mp4\n");
  for (const n of ["a-first.mp4", "b-second.mov"]) cpSync(join(dir, "fixture", "video", n), join(dir, "ordered", "video", n));
  ordered = await run("run_ordered", Edits.parse({ clips: [{ op: "music", on: true }] }), join(dir, "ordered"));
  edited = await run("run_edited", Edits.parse({ clips: [{ op: "move", clip: "clip-0001", after: "start" }, { op: "trim", clip: "clip-0000", edge: "end", toMs: 1500 }] }));
}, 60_000);
let edited: RunResult;
let ordered: RunResult;
const film = (r: RunResult) => TimelineV2.parse((r.artifacts.get("compose")?.[0]?.out as { timeline: unknown }).timeline);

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

describe("clips joined from a chat", () => {
  test("order.txt gives the order the clips were attached in, over their names", () => {
    expect(ordered.failed).toEqual([]);
    expect(film(ordered).sources?.["clip-0000"]?.name).toBe("b-second.mov");
    expect(film(ordered).segments[0]!.shots.map((x) => x.id)).toEqual(["clip-0000", "clip-0001"]);
  });
});

test("music is made once for a film that asked, and not for one that did not", () => {
  expect(ordered.artifacts.get("music")).toHaveLength(1);
  expect(film(ordered).audio.filter((a) => a.role === "music")).toHaveLength(1);
  expect(result.artifacts.get("music") ?? []).toEqual([]);
});

describe("clip edits and transcripts (S7)", () => {
  test("a clip with sound is transcribed, and its words ride on the film's sources", () => {
    expect(result.artifacts.get("transcribe")?.map((a) => a.unitId)).toEqual(["transcribe-0000", "transcribe-0001"]);
    expect(film(result).sources?.["clip-0000"]?.words?.length).toBeGreaterThan(0);
  });

  test("each clip keeps the file name it was supplied as: what a person calls it", () => {
    expect(film(result).sources?.["clip-0000"]?.name).toBe("a-first.mp4");
    expect(film(result).sources?.["clip-0001"]?.name).toBe("b-second.mov");
  });

  test("a run with clip edits replays them on the clips as ingested", () => {
    expect(edited.failed).toEqual([]);
    const shots = film(edited).segments[0]!.shots;
    expect(shots.map((s) => s.id)).toEqual(["clip-0001", "clip-0000"]);
    expect(shots[1]!.durationMs).toBe(1500);
  });

  test("an edit re-probes and re-transcribes nothing: the same artifacts as the clean run", () => {
    const ids = (r: RunResult, s: string) => r.artifacts.get(s)?.map((a) => a.id);
    expect(ids(edited, "ingest")).toEqual(ids(result, "ingest"));
    expect(ids(edited, "transcribe")).toEqual(ids(result, "transcribe"));
  });
});
