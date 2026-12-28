import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { runs, stageRuns } from "@core/db/schema.ts";
import { episodeCommand } from "@cli/episode-command.ts";
import { loadEpisode } from "@shared/episode.ts";
import { prepareScene } from "@shared/episode-make.ts";

const root = mkdtempSync(join(tmpdir(), "episode-cli-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const ran: string[][] = [];
const o = { root: join(root, "episodes"), store: join(root, "artifacts"), dbPath: join(root, "not-there-yet", "m.db"), main: async (argv: string[]) => { ran.push(argv); return 0; } };
const avs = async (...args: string[]) => await episodeCommand(args, o);

test("import, show, check, edit, approve and make, on one plan", async () => {
  const read = await avs("import", "ep-1", "test/fixtures/episode", "--series", "vikram-betaal");
  expect(read).toMatchObject({ code: 0, out: expect.stringContaining("3 scenes") });
  expect((await avs("import", "ep-1", "test/fixtures/episode", "--series", "vikram-betaal"))).toMatchObject({ code: 2, out: expect.stringContaining("is there already") });
  expect((await avs("show", "ep-1")).out).toMatch(/7\s+The truth.*not made/u);

  const checked = await avs("check", "ep-1", "--scene", "7");
  expect(checked.code).toBe(1);
  expect(checked.out).toContain("no picture called");
  expect((await avs("make", "ep-1", "--scene", "7")).code).toBe(2);
  expect(ran).toEqual([]);

  const edited = await avs("edit", "ep-1", '[{"op":"shot","scene":7,"shot":"02","set":{"line":"डरो मत।"}}]');
  expect(edited).toMatchObject({ code: 0, out: expect.stringContaining("scene 7, shot 02") });
  expect(loadEpisode("ep-1", o.root).scenes[0]!.shots.find((s) => s.id === "02")?.line).toBe("डरो मत।");
  expect((await avs("edit", "ep-1", "not json")).code).toBe(2);

  for (const name of new Set(loadEpisode("ep-1", o.root).scenes.flatMap((s) => s.shots.map((x) => x.picture)))) writeFileSync(join(o.root, "ep-1", "pictures", `${name}.png`), name);
  expect((await avs("check", "ep-1", "--scene", "7")).out).toContain("has not been looked at");
  expect((await avs("approve", "ep-1", "--all")).out).toMatch(/approved/u);
  expect((await avs("check", "ep-1", "--scene", "7")).code).toBe(0);
});

test("a scene is run by the pipeline itself; more than three Colab units are asked about first, mock tools never", async () => {
  expect((await avs("make", "ep-1", "--scene", "7", "--profile", "mock-episode")).code).toBe(1); // it ran, and left no film
  expect(ran.at(-1)?.slice(0, 2)).toEqual(["run", expect.stringContaining("scene-7")]);
  expect(ran.at(-1)).toContain("mock-episode");
  const before = ran.length;
  const asked = await avs("make", "ep-1");
  expect(asked).toMatchObject({ code: 2, out: expect.stringMatching(/units.*--yes/u) });
  expect(ran.length).toBe(before);
});

test("nothing is joined while a scene is missing, and an unknown episode or verb says what there is", async () => {
  expect(await avs("join", "ep-1")).toMatchObject({ code: 1, out: expect.stringContaining("scene 7 is not made") });
  expect((await avs("show", "nope")).out).toContain("ep-1");
  expect((await avs("dance")).out).toContain("avs episode import");
});

test("a plan is begun and written from the terminal: new, plan <file>, and the chat's own words", async () => {
  expect(await avs("new", "ep-2", "--series", "nobody")).toMatchObject({ code: 2, out: expect.stringContaining("vikram-betaal") });
  expect((await avs("new", "ep-2", "--series", "vikram-betaal", "--title", "Second")).code).toBe(0);
  expect((await avs("new", "ep-2", "--series", "vikram-betaal")).code).toBe(2);
  expect((await avs("plan", "ep-2", "test/fixtures/episode/PLAN.md")).code).toBe(0);
  expect(loadEpisode("ep-2", o.root)).toMatchObject({ title: "Second", scenes: [{ n: 7 }, { n: 12 }, { n: 13 }] });
  expect((await avs("plan", "ep-2", "test/fixtures/episode/SCENE-7.md")).code).toBe(0);
  expect(loadEpisode("ep-2", o.root).scenes[0]!.shots.length).toBe(4);
  expect((await avs("plan", "ep-2", "test/fixtures/episode/none.md")).code).toBe(2);

  expect(await avs("say", "ep-2", "scene 7 shot 2 feeling sad 2")).toMatchObject({ code: 0, out: expect.stringContaining("scene 7, shot 02") });
  expect(loadEpisode("ep-2", o.root).scenes[0]!.shots[1]).toMatchObject({ emotion: "sad", intensity: 2 });
  expect((await avs("say", "ep-2", "make scene 7")).out).toContain("no picture called");
  expect((await avs("say", "ep-2", "dance")).code).toBe(2);
});

test("one scene is shown shot by shot, with what its last run made new and what it used again", async () => {
  const db = createDb(o.dbPath);
  const e = loadEpisode("ep-1", o.root);
  db.insert(runs).values({ runId: "run_1", projectId: "ep-1-scene-7", fixtureDir: prepareScene(e, 7, o), profileId: "mock-episode", formatId: "episode", topic: "t", targetMinutes: 1, seed: 1, startedAt: new Date() }).run();
  db.insert(stageRuns).values({ runId: "run_1", stage: "tts", seq: 1, providerId: "x", planned: 3, reused: 2, produced: 1, failed: 0, durationMs: 1, startedAt: new Date() }).run();
  const { code, out } = await avs("show", "ep-1", "--scene", "7", "--profile", "mock-episode");
  expect(code).toBe(0);
  expect(out).toMatch(/02\s+TALK.*डरो मत/u);
  expect(out).toMatch(/tts\s+2 used again, 1 made/u);
  expect((await avs("show", "ep-1", "--scene", "99")).code).toBe(2);
  expect(JSON.parse((await avs("show", "ep-1", "--json")).out)).toMatchObject({ id: "ep-1", scenes: [{ n: 7 }, { n: 12 }, { n: 13 }] });
});
