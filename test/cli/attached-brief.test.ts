import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@core/config/load.ts";
import { applyBrief } from "@cli/apply-brief.ts";

/**
 * Images attached to the run are the film, not candidates for it. The brief is
 * where a run learns it has them, so it is where the router is told to use them
 * all — and to generate only what a person asked for beyond them.
 */
const fixtureWith = (n: number): string => {
  const dir = join(mkdtempSync(join(tmpdir(), "avs-ab-")), "fixture");
  mkdirSync(join(dir, "images"), { recursive: true });
  for (let i = 0; i < n; i++) writeFileSync(join(dir, "images", `p${i}.png`), "x");
  return dir;
};
const hybridOf = async (images: number, attached: number) => {
  const profile = await loadProfile("profiles/fast-animated.yaml");
  applyBrief(profile, { images, fixtureDir: fixtureWith(attached) });
  return profile.providers["hybrid/photo-or-generate"] as Record<string, unknown>;
};

describe("applyBrief with attached images", () => {
  test("5 attached, no count asked: use all, generate none", async () => {
    expect(await hybridOf(0, 5)).toMatchObject({ useAll: true, generate: 0 });
  });

  test("5 attached, 8 asked for: generate the 3 that were not supplied", async () => {
    expect(await hybridOf(8, 5)).toMatchObject({ useAll: true, generate: 3 });
  });

  test("5 attached, 3 asked for: still all five, none generated", async () => {
    expect(await hybridOf(3, 5)).toMatchObject({ useAll: true, generate: 0 });
  });

  test("nothing attached: the router matches and generates as before", async () => {
    expect((await hybridOf(0, 0))["useAll"]).toBeUndefined();
  });
});
