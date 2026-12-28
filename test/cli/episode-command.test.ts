import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { episodeCommand } from "@cli/episode-command.ts";
import { loadEpisode } from "@shared/episode.ts";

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
