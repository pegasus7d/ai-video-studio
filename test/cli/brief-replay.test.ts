import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@core/config/load.ts";
import { brief, replayBrief } from "@cli/brief.ts";

/**
 * A re-render of a film is that film again. `avs redo` left out what the request had written
 * into the profile, so "remove captions" on a film with the person's own narration wrote it a
 * new script and drew it new pictures (run_my5nt8xz, 2026-12-27).
 */
const dir = mkdtempSync(join(tmpdir(), "avs-replay-"));
const fixtureDir = join(dir, "fixture");
const real = globalThis.fetch;
let asked = 0;
beforeAll(() => {
  mkdirSync(join(fixtureDir, "images"), { recursive: true });
  writeFileSync(join(fixtureDir, "images", "a.png"), "x");
  writeFileSync(join(fixtureDir, "narration.txt"), "It rained.\nThen it stopped.\n");
  // The model's answers, in the order the brief asks: a mood, then an era.
  globalThis.fetch = (async () => {
    asked += 1;
    return Response.json({ message: { content: JSON.stringify({ mood: "tense", era: "the 1920s" }) }, done: true });
  }) as unknown as typeof fetch;
});
afterAll(() => { globalThis.fetch = real; });

test("a redo is told what the run was told, and asks no model again", async () => {
  const [ran, redone, again] = await Promise.all([1, 2, 3].map(() => loadProfile("profiles/hybrid-fast.yaml")));
  const o = { fixtureDir, topic: "rain" };
  mkdirSync(join(dir, "a")); mkdirSync(join(dir, "b")); mkdirSync(join(dir, "c"));
  await brief(ran!, { ...o, images: 3, keep: join(dir, "a") });
  const before = asked;
  await replayBrief(redone!, join(dir, "a"), { ...o, keep: join(dir, "b") });
  expect(redone).toEqual(ran!);
  expect(redone!.route["script"]).toEqual(["fixture"]);
  // And a redo of that redo.
  await replayBrief(again!, join(dir, "b"), { ...o, keep: join(dir, "c") });
  expect(again).toEqual(ran!);
  expect(asked).toBe(before);
});

test("a run from before the brief was kept still speaks its own narration over its own pictures", async () => {
  const p = await loadProfile("profiles/hybrid-fast.yaml");
  mkdirSync(join(dir, "old"));
  const before = asked;
  await replayBrief(p, join(dir, "old"), { fixtureDir, topic: "rain", keep: join(dir, "old") });
  expect(p.route["script"]).toEqual(["fixture"]);
  expect(p.providers["hybrid/photo-or-generate"]).toMatchObject({ useAll: true, generate: 0 });
  expect(asked).toBe(before);
});
