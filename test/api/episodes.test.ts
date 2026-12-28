import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { episodes } from "@api/episodes.ts";
import { episodeReply } from "@api/chat-episode.ts";
import type { SpawnOptions } from "@api/spawn-run.ts";
import { createDb } from "@core/db/client.ts";
import { createThread, messagesFor } from "@core/thread-store.ts";
import { hashOf, loadEpisode, picturesOf, saveEpisode } from "@shared/episode.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });
let o: { root: string; store: string; dbPath: string; start: (run: SpawnOptions) => void; busy: () => boolean; profile?: string };
let started: SpawnOptions[] = [], busy = false;
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "episodes-api-"));
  dirs.push(dir); started = []; busy = false;
  o = { root: join(dir, "episodes"), store: join(dir, "artifacts"), dbPath: join(dir, "m.db"), start: (run) => { started.push(run); }, busy: () => busy };
  const { episode } = episodeFromTables("ep-1", "vikram-betaal", "test/fixtures/episode");
  saveEpisode(episode, o.root);
  for (const n of new Set(episode.scenes.flatMap((s) => s.shots.map((x) => x.picture)))) writeFileSync(join(o.root, "ep-1", "pictures", `${n}.png`), n);
});
const approveAll = () => { const e = loadEpisode("ep-1", o.root); saveEpisode({ ...e, approved: Object.fromEntries(Object.entries(picturesOf(e, o.root)).map(([k, p]) => [k, hashOf(p)])) }, o.root); };
const call = async (path: string, body?: unknown) => {
  const res = await episodes(o).request(path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, json: res.headers.get("content-type")?.includes("json") === true ? await res.json() as Record<string, never> : undefined };
};

describe("the panel's half", () => {
  test("an episode as it is drawn: its scenes with their shots, state, problems and cost, and its pictures", async () => {
    expect((await call("/episodes")).json).toEqual({ episodes: [{ id: "ep-1", title: "आधी रात का वचन" }] } as never);
    const { json } = await call("/episodes/ep-1");
    expect(json).toMatchObject({ id: "ep-1", next: 7, scenes: [{ n: 7, state: "not made", shots: expect.any(Array), cost: expect.stringContaining("units") }, { n: 12 }, { n: 13 }] });
    expect(JSON.stringify(json)).toContain('"approved":false');
    expect((await call("/episodes/ep-1/pictures/betaal-face")).status).toBe(200);
    expect((await call("/episodes/ep-1/pictures/..%2Fepisode")).status).toBe(404);
    expect((await call("/episodes/nope")).status).toBe(404);
  });
  test("a hand's change goes through the same check as everybody's, and a wrong one says why", async () => {
    const good = await call("/episodes/ep-1/ops", { ops: [{ op: "shot", scene: 7, shot: "02", set: { line: "डरो मत।" } }] });
    expect(good).toMatchObject({ status: 200, json: { described: ["scene 7, shot 02: line = डरो मत।"] } });
    expect(await call("/episodes/ep-1/ops", { ops: [{ op: "shot", scene: 7, shot: "02", set: { voice: "Nobody" } }] })).toMatchObject({ status: 400, json: { error: expect.stringContaining("Nobody") } });
  });
  test("a scene is made one at a time, and only when its plan is right and its cost is agreed", async () => {
    expect(await call("/episodes/ep-1/scenes/7/make", {})).toMatchObject({ status: 400, json: { error: expect.stringContaining("looked at") } });
    approveAll();
    busy = true;
    expect((await call("/episodes/ep-1/scenes/7/make", {})).status).toBe(409);
    busy = false;
    expect(await call("/episodes/ep-1/scenes/7/make", {})).toMatchObject({ status: 202, json: { runId: expect.stringMatching(/^run_/u) } });
    expect(started[0]).toMatchObject({ profileId: "episode", projectId: "ep-1-scene-7", stages: expect.arrayContaining(["check"]) });
  });
  test("the join is refused, with every scene that is missing", async () => {
    expect(await call("/episodes/ep-1/join", {})).toMatchObject({ status: 400, json: { error: expect.stringContaining("scene 7 is not made") } });
  });
});

describe("the chat's half", () => {
  const say = async (text: string, confirmed = false) => {
    const db = createDb(o.dbPath), thread = createThread(db, "t");
    const answer = await episodeReply(db, thread, text, { ...o, confirmed });
    return { answer, kept: messagesFor(db, thread).length };
  };
  const shot = (id: string) => loadEpisode("ep-1", o.root).scenes[0]!.shots.find((s) => s.id === id)!;
  test("a line, a feeling and a voice are changed in words", async () => {
    expect((await say('scene 7 shot 2 line: "डरो मत।"')).answer?.body).toMatchObject({ kind: "episode", id: "ep-1", says: expect.stringContaining("डरो मत।") });
    await say("scene 7 shot 2 feeling sad 2");
    expect(shot("02")).toMatchObject({ line: "डरो मत।", emotion: "sad", intensity: 2 });
    await say("scene 7 shot 2 voice Sam");
    expect(shot("02").voice).toBe("Sam");
    await say("scene 7 shot 2 key words मत");
    expect(shot("02").keys).toEqual(["मत"]);
    await say("scene 7 shot 2 key words none");
    expect(shot("02").keys).toEqual([]);
    expect((await say("scene 7 shot 2 feeling teasing")).answer?.body).toMatchObject({ kind: "refused", reason: expect.stringContaining("laughing") });
  });
  test("a bad shot is painted again, and the pictures of a scene approved", async () => {
    await say("paint scene 7 shot 2 again");
    expect(shot("02").take).toBe(2);
    await say("approve the pictures of scene 7");
    expect(Object.keys(loadEpisode("ep-1", o.root).approved)).toContain("madansena-face");
  });
  test("a table pasted for a scene becomes its shots", async () => {
    const answer = await say("scene 12:\n\n| # | Kind | Picture → what moves | Voice | Line |\n|---|---|---|---|---|\n| 01 | TALK | betaal-face → he grins | Bob happy 1 | राजा, तुम बोले! |");
    expect(answer.answer?.body["says"]).toContain("scene 12");
    expect(loadEpisode("ep-1", o.root).scenes.find((s) => s.n === 12)?.shots).toMatchObject([{ id: "01", kind: "TALK", voice: "Bob", line: "राजा, तुम बोले!" }]);
  });
  test("a new episode, its scenes from a pasted plan", async () => {
    const plan = "new episode ep-2 in vikram-betaal\n\n| # | Scene | Place | Who |\n|---|---|---|---|\n| 1 | The gift | court | Vikram |\n| 2 | The riddle | forest | Betaal |";
    expect((await say(plan)).answer?.body).toMatchObject({ kind: "episode", id: "ep-2" });
    expect(loadEpisode("ep-2", o.root).scenes.map((s) => [s.n, s.name, s.part])).toEqual([[1, "The gift", "story"], [2, "The riddle", "riddle"]]);
  });
  test("a scene is made: the run is shown like any other; the join says what is missing", async () => {
    approveAll();
    expect((await say("make the next scene")).answer).toMatchObject({ status: 202, body: { kind: "run", topic: expect.stringContaining("scene 7") } });
    expect(started.length).toBe(1);
    expect((await say("join the episode")).answer?.body).toMatchObject({ kind: "refused", reason: expect.stringContaining("not made") });
    const e = loadEpisode("ep-1", o.root);
    saveEpisode({ ...e, titleCard: "gone.mp4" }, o.root);
    expect((await say("join the episode")).answer?.body).toMatchObject({ kind: "refused", reason: expect.stringContaining("gone.mp4") });
    expect((await say("show the episode")).answer?.body["says"]).toMatch(/scene 7/iu);
  });
  test("words about anything else are left to the rest of the chat, and nothing is kept", async () => {
    for (const t of ["make an episode about ants", "make shot 2 seven seconds", "make a scene with rain", "Vikram and Betaal walk"]) expect(await say(t)).toEqual({ answer: undefined, kept: 0 });
  });
});
