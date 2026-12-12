import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { hashJson } from "@core/hash.ts";
import { runPipeline, type RunResult } from "@pipeline/run.ts";
import { requirements, upgrade } from "@core/timeline-upgrade.ts";
import { TimelineV1 } from "@core/timeline.ts";

/**
 * The `ir-compat` gate (plan 07 §3.2, ADR 0017): IR v2 changes no existing film.
 *
 * Both numbers below were recorded on the commit BEFORE IR v2 landed (762f7e5),
 * from the demo fixture through the mock profile. The artifactId is the cache key,
 * so if it moves every existing compose and render artifact goes stale; the
 * timeline hash is what the renderers actually read, so if it moves a still film
 * changes even where the key did not. Never update them to make this pass — a new
 * value here means the IR change touched v1, and that is the bug.
 *
 * The one sanctioned move: the artifactId hashes compose's `version`, so a deliberate
 * logic bump moves it while the timeline hash stays put. 1.0.0 -> 1.1.0 (overlong shots
 * split into moves, sub-shots.ts) moved it from c72656c8…; the demo has no overlong
 * shot, so its timeline is byte-for-byte what it was.
 */
const DEMO_COMPOSE_ARTIFACT_ID = "60e958b996bac1362da2d77ab3babc0df4be00d3e63f3da30d95ff3fa47e8b75";
const DEMO_TIMELINE_HASH = "b44511d02a0d2e4a058acb6ffbb946e47c0ee45162469d79be5bbab0f0084511";

const dir = mkdtempSync(join(tmpdir(), "avs-compat-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let result: RunResult;
beforeAll(async () => {
  result = await runPipeline({
    db: createDb(join(dir, "manifest.db")),
    profile: await loadProfile("profiles/mock.yaml"),
    format: await loadFormat("formats/demo.yaml"),
    projectId: "e2e", runId: "run_compat",
    workDir: join(dir, "work"), artifactsDir: join(dir, "artifacts"),
    seed: 0, topic: "The last climb of Mallory and Irvine", targetMinutes: 1,
  });
});

const compose = () => result.artifacts.get("compose")?.[0];
const timeline = () => (compose()?.out as { timeline: unknown }).timeline;

describe("ir-compat: the demo film through IR v2", () => {
  test("the demo's compose artifactId is unchanged", () => {
    expect(compose()?.id).toBe(DEMO_COMPOSE_ARTIFACT_ID);
  });

  test("the timeline it emits is byte-for-byte the v1 it always was", () => {
    expect(TimelineV1.parse(timeline()).version).toBe(1);
    expect(hashJson(timeline())).toBe(DEMO_TIMELINE_HASH);
  });

  test("upgrade(demo) needs nothing a still renderer lacks", () => {
    expect([...requirements(upgrade(TimelineV1.parse(timeline())))]).toEqual([]);
  });
});
