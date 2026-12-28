import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import editEpisode from "@tools/edit_episode.ts";
import readEpisode from "@tools/read_episode.ts";
import { episodeFromTables } from "@shared/episode-tables.ts";
import { saveEpisode } from "@shared/episode.ts";

const dir = mkdtempSync(join(tmpdir(), "episode-tools-"));
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

test("a director reads an episode and changes it through the one check", async () => {
  saveEpisode(episodeFromTables("ep-1", "vikram-betaal", "test/fixtures/episode").episode, dir);
  const ctx = { caller: "director", busy: () => false, budget: budgetOf(0), dbPath: join(dir, "m.db"), episodesDir: dir };
  const read = await runTool(readEpisode, { episode: "ep-1" }, ctx);
  if (!read.ok) throw new Error(read.detail);
  expect(read.value.scenes[0]).toMatchObject({ n: 7, state: "not made" });
  const done = await runTool(editEpisode, { episode: "ep-1", ops: [{ op: "scene", scene: 7, set: { mood: "still" } }] }, ctx);
  expect(done).toMatchObject({ ok: true, value: { described: ["scene 7: mood = still"] } });
  expect(await runTool(editEpisode, { episode: "ep-1", ops: [{ op: "remove-scene", scene: 99 }] }, ctx)).toMatchObject({ ok: false });
});
