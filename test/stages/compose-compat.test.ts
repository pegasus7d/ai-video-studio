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
 *
 * And one deliberate move of BOTH, decided by the owner (2026-12-12, "a picture should
 * never sit on one move for long"): compose 1.2.0 splits every shot over 4 s, so every
 * film's timeline changes, the demo's included (its 4.8–7.5 s shots are two moves each).
 * Was artifactId 60e958b9…, timeline b44511d0…. Not a v1 field change: still v1.
 *
 * compose 1.3.0 (ADR 0029: an i2v clip plays once, then the still's camera move) moved the
 * artifactId again from 9cc2a18a…; the demo animates nothing, so its timeline is unchanged.
 *
 * `captions: on|off` (owner, 2026-12-27: captions only when asked for) is part of compose's
 * input, so switching them is a new film. It moved the artifactId from 6723750f…; the words
 * stay in the timeline and `render` leaves them out, so the timeline hash did not move.
 *
 * compose 1.4.0 (a joined clip left at an end of the film takes back the sound it had under its
 * neighbour) moved the artifactId from a89e5e34…; the demo joins no clips, so its timeline did not.
 * 1.5.0 (long pauses cut out of a clip) moved it from 0cf8161e…, and the timeline not either.
 */
const DEMO_COMPOSE_ARTIFACT_ID = "a53976e7a821991ac40b6b3093f36e91cf2a75b970113f43e3ff845ac3611b7f";
const DEMO_TIMELINE_HASH = "0ba921d0376d589565d72d92cacb0e95cbdc80ebd889becc6598dab17ed6fdce";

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
