import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { foldLog } from "@core/edits.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { runPipeline, type RunResult } from "@pipeline/run.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * An effect through a real run (plan 07 S13), under `mock-track`: analysis is made
 * up, everything else is the pipeline. The `react` gate's cache half is here — a
 * re-style (another param) re-measures nothing.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-effect-run-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = createDb(join(dir, "manifest.db"));
const effect = (count: number) => foldLog([{ op: "effect", block: "star-particles", clip: "clip-0000", fromMs: 500, seconds: 1, params: { count } }]);
let first: RunResult;
let restyle: RunResult;

beforeAll(async () => {
  const { path: ffmpeg } = await resolveFfmpeg();
  mkdirSync(join(dir, "fixture", "video"), { recursive: true });
  await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=160x90:r=30:d=2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "fixture", "video", "a.mp4")]);
  const profile = await loadProfile("profiles/mock-track.yaml");
  profile.route["render"] = ["mock/render"];
  const run = async (runId: string, count: number) => runPipeline({
    db, profile, format: await loadFormat("formats/demo.yaml"), edits: effect(count),
    projectId: "fx", runId, workDir: join(dir, "work", runId), artifactsDir: join(dir, "artifacts"),
    seed: 0, topic: "", targetMinutes: 1, fixtureDir: join(dir, "fixture"),
  });
  first = await run("run_fx1", 60);
  restyle = await run("run_fx2", 90);
}, 60_000);

describe("an effect, end to end", () => {
  test("compose draws it as the matte sandwich over the measured clip", () => {
    expect(first.failed).toEqual([]);
    const t = TimelineV2.parse((first.artifacts.get("compose")?.[0]?.out as { timeline: unknown }).timeline);
    expect(t.segments[0]!.overlays.map((e) => e.id)).toEqual(["effect-0-behind", "effect-0-person", "effect-0-front"]);
    // S14: the clip's camera path is bound too, so the stars stay in the scene.
    expect(t.segments[0]!.overlays[0]).toMatchObject({ tracks: { scene: "camera-clip-0000" } });
  });

  test("a re-style reuses every analysis artifact and re-composes", () => {
    const id = (r: RunResult, stage: string) => r.artifacts.get(stage)?.map((a) => a.id);
    for (const stage of ["ingest", "landmarks", "matte", "camera"]) expect(id(restyle, stage)).toEqual(id(first, stage));
    expect(id(first, "camera")).toHaveLength(1);
    expect(id(restyle, "compose")).not.toEqual(id(first, "compose"));
  });
});
