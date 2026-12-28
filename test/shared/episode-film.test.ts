import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { linkRunArtifact, put, putRun } from "@core/manifest.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { episodeDir, hashOf, saveEpisode, type Episode } from "@shared/episode.ts";
import { joinEpisode, joinPlan } from "@shared/episode-join.ts";
import { makeProblems, paintedMinutesOf, prepareScene, sceneRun, scenesOf } from "@shared/episode-make.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";
import { cuesOf } from "@shared/sounds.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { probeFile } from "@shared/video-probe.ts";

const root = mkdtempSync(join(tmpdir(), "episode-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const o = { root: join(root, "episodes"), store: join(root, "artifacts") };
const { path: ffmpeg } = await resolveFfmpeg();
const small = ["-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac"];
const clip = async (path: string, seconds: number, colour = "testsrc2") => {
  await runOrThrow(ffmpeg, ["-y", "-v", "error", "-f", "lavfi", "-i", `${colour}=s=320x180:r=24:d=${seconds}`, "-f", "lavfi", "-i", `sine=f=330:d=${seconds}`, ...small, path]);
  return path;
};

const { episode: read } = episodeFromTables("ep-1", "vikram-betaal", "test/fixtures/episode");
saveEpisode(read, o.root);
const names = [...new Set(read.scenes.flatMap((s) => s.shots.map((x) => x.picture)))];
for (const n of names) writeFileSync(join(episodeDir("ep-1", o.root), "pictures", `${n}.png`), n);
const approved = Object.fromEntries(names.map((n) => [n, hashOf(join(episodeDir("ep-1", o.root), "pictures", `${n}.png`))]));
const e: Episode = { ...read, approved, scenes: read.scenes.map((s) => ({ ...s, bed: ["night-forest", "far crickets"], shots: s.shots.map((x, i) => (i === 0 ? { ...x, sounds: ["owl-hoot @1.5", "wind through branches"] } : { ...x, sounds: [] })) })) };

describe("a scene is made as a film of its own", () => {
  test("its folder has the scene as the story, and its sounds: a library name is played, other words are made", () => {
    const dir = prepareScene(e, 7, o);
    expect(JSON.parse(readFileSync(join(dir, "script.txt"), "utf8"))).toMatchObject({ episode: "ep-1", scene: { n: 7 } });
    const cues = cuesOf(dir);
    const last = e.scenes[0]!.shots.length * 10;
    expect(cues.map((c) => [c.ask.from === "library" ? c.ask.name : c.ask.prompt, c.ask.loops, c.first, c.last, c.atMs])).toEqual([
      ["night-forest", true, 10, last, 0], ["far crickets", true, 10, last, 0], ["owl-hoot", false, 10, 10, 1500], ["wind through branches", false, 10, 10, 0],
    ]);
  });
  test("the same scene has the same folder; one line changed is another, and other scenes keep theirs", () => {
    const changed = { ...e, scenes: e.scenes.map((s) => (s.n === 7 ? { ...s, shots: s.shots.map((x) => (x.id === "02" ? { ...x, line: "डरो मत।" } : x)) } : s)) };
    expect(prepareScene(e, 7, o)).toBe(prepareScene(e, 7, o));
    expect(prepareScene(changed, 7, o)).not.toBe(prepareScene(e, 7, o));
    expect(prepareScene(changed, 12, o)).toBe(prepareScene(e, 12, o));
  });
  test("it runs under its own name, so its recordings and clips are found again when a shot changes", () => {
    expect(sceneRun(e, 7, "/d", "episode")).toMatchObject({ fixtureDir: "/d", profileId: "episode", formatId: "episode", projectId: "ep-1-scene-7", language: "hi", animate: "off" });
  });
  test("an unapproved picture stops it before anything is recorded", () => {
    expect(makeProblems({ ...e, approved: {} }, 7, o).filter((p) => p.level === "stop")[0]?.what).toContain("has not been looked at");
    expect(makeProblems(e, 7, o).filter((p) => p.level === "stop")).toEqual([]);
  });
  test("only TALK and ACT cost a GPU", () => {
    const stills = { ...e, scenes: e.scenes.map((s) => ({ ...s, shots: s.shots.filter((x) => x.kind === "STILL") })) };
    expect(paintedMinutesOf(stills.scenes[0]!)).toBe(0);
    expect(paintedMinutesOf(e.scenes[0]!)).toBeGreaterThan(0.15);
  });
});

const db = createDb(":memory:");
let film = "", clock = 1_000_000;
const made = (n: number, videoPath: string, seconds: number, findings: object[] = [], ep = e) => {
  const runId = `run_${n}_${crypto.randomUUID().slice(0, 4)}`;
  const shots = ep.scenes.find((s) => s.n === n)!.shots;
  const each = Math.floor(seconds * 1000 / shots.length);
  putRun(db, { runId, projectId: `ep-1-scene-${n}`, profileId: "episode", formatId: "episode", topic: "t", fixtureDir: prepareScene(ep, n, o), targetMinutes: 1, seed: 0, startedAt: new Date(clock += 1000) });
  const out = { videoPath, durationMs: seconds * 1000, lufs: -16, peakDb: -3, findings, shots: shots.map((x, i) => ({ index: Number(x.id) * 10, startMs: i * each, durationMs: each })) };
  linkRunArtifact(db, runId, put(db, {
    runId, projectId: `ep-1-scene-${n}`, formatId: "episode", stage: "check", unitId: "check-0000", inputHash: runId, providerId: "mock/check", providerVersion: "1", paramsHash: "p", seed: 0,
    status: "ok", paths: [videoPath], out, parents: [], durationMs: 1, costUsd: 0, error: null,
  }), false);
};

describe("what is made, and the join", () => {
  test("a scene without a film is not made; the join says which ones are missing", () => {
    expect(scenesOf(db, e, "episode", o).map((s) => [s.n, s.state])).toEqual(e.scenes.map((s) => [s.n, "not made"]));
    const plan = joinPlan(e, scenesOf(db, e, "episode", o), {});
    expect("problems" in plan && plan.problems.join()).toMatch(/scene 7 is not made/u);
  });
  test("hook, intro, title card, the story, the riddle, the answer, the end: in that order, at -14 LUFS, with its chapters", async () => {
    film = await clip(join(root, "scene.mp4"), 6);
    for (const s of e.scenes) made(s.n, film, 6);
    const intro = await clip(join(root, "intro.mp4"), 2), card = await clip(join(episodeDir("ep-1", o.root), "card.mp4"), 1);
    const full: Episode = { ...e, titleCard: "card.mp4", endScreen: "card.mp4" };
    const plan = joinPlan(full, scenesOf(db, full, "episode", o), { intro, titleCard: card, endScreen: card });
    if ("problems" in plan) throw new Error(plan.problems.join());
    const labels = plan.parts.map((p) => p.name);
    expect(labels.filter((l, i) => l !== labels[i - 1])).toEqual(["Hook", "Intro", "Title card", ...e.scenes.map((s) => s.name), "End screen"]);
    const out = await joinEpisode(full, plan.parts, { ...o, canvas: { width: 320, height: 180, fps: 24 } });
    const probe = await probeFile(out.videoPath);
    expect(Math.abs(probe.durationMs - (4000 + plan.parts.filter((p) => p.toMs > 0).reduce((n, p) => n + p.toMs - p.fromMs, 0)))).toBeLessThan(200);
    expect(Math.abs(out.lufs + 14)).toBeLessThan(0.6);
    expect(out.peakDb).toBeLessThanOrEqual(-1);
    expect(out.parts.map((p) => p.name)).toContain("Intro");
    expect(out.parts[0]!.atMs).toBe(0);
  }, 60_000);
  test("a part shorter than its own fades is joined all the same", async () => {
    const parts = [{ name: "Hook", path: film, fromMs: 0, toMs: 42 }, { name: "The truth", path: film, fromMs: 0, toMs: 2000 }];
    expect((await joinEpisode(e, parts, { ...o, canvas: { width: 320, height: 180, fps: 24 } })).durationMs).toBeGreaterThan(1900);
  }, 30_000);
  test("a scene with something wrong is not joined until somebody says so; one to look at is", () => {
    made(7, film, 6, [{ level: "wrong", atMs: 1000, shot: 20, what: "it is silent for 2.0 s" }]);
    const now = scenesOf(db, e, "episode", o);
    expect(now[0]).toMatchObject({ n: 7, state: "made" });
    const plan = joinPlan(e, now, {});
    expect("problems" in plan && plan.problems.join()).toMatch(/scene 7.*shot 02.*silent/u);
    expect("parts" in joinPlan(e, now, {}, { anyway: true })).toBe(true);
  });
  test("a changed scene is not the one that was made", () => {
    const changed = { ...e, scenes: e.scenes.map((s) => (s.n === 12 ? { ...s, mood: "quiet", place: "another place" } : s)) };
    expect(scenesOf(db, changed, "episode", o).find((s) => s.n === 12)?.state).toBe("changed");
    expect(existsSync(o.store)).toBe(true);
  });
});
