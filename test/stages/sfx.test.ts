import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import stage from "@stages/sfx/stage.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-sfx-"));
afterAll(() => { rmSync(dir, { recursive: true }); });
const plan = (yaml: string, upstream: unknown[] = [{ stage: "beats", unitId: "beats-0000", out: {} }]) => {
  writeFileSync(join(dir, "sounds.yaml"), yaml);
  return stage.plan(upstream as never, { seed: 3, request: { fixtureDir: dir } } as never);
};

describe("sfx stage", () => {
  test("one unit a sound, however many shots it is heard in", async () => {
    const units = await plan("- { shot: 1, sound: owl-hoot }\n- { shot: 2, sound: owl-hoot, at: 2 }\n- { shot: 2, make: a whoosh }");
    expect(units.map((u) => u.unitId)).toEqual(["sfx-owl-hoot", expect.stringMatching(/^sfx-a-whoosh-/u)]);
  });

  test("moving a sound does not make it again", async () => {
    const [[a], [b]] = [await plan("- { shot: 1, make: a whoosh }"), await plan("- { shot: 5, at: 3, gainDb: 6, make: a whoosh }")];
    expect(b!.inputHash).toBe(a!.inputHash);
  });

  test("a film of clips has no shots to put one in", async () => {
    expect(await plan("- { shot: 1, sound: owl-hoot }", [])).toEqual([]);
  });
});
