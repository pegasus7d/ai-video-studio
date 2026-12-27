import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/sfx/library-cc0.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-lib-"));
afterAll(() => { rmSync(dir, { recursive: true }); });
const run = async (input: object) => {
  const ctx = { signal: new AbortController().signal, artifactPath: (_s: string, u: string, h: string, ext: string) => join(dir, `${u}-${h}.${ext}`) };
  return await Array.fromAsync(provider.run([{ unitId: "sfx-x", inputHash: "h", seed: 1, input }] as never, {}, ctx as never));
};

describe("library/cc0", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta).toMatchObject({ stage: "sfx", id: "library/cc0", heavy: false });
  });

  test("gives the recording, with how long and how loud it is", async () => {
    const [r] = await run({ from: "library", name: "sword-draw", hash: "x", loops: false });
    if (r?.ok !== true) throw new Error("no sound");
    expect(existsSync(r.out.audioPath)).toBe(true);
    expect(r.out.durationMs).toBe(1250);
    expect(r.out.lufs).toBeWithin(-30, -20);
  });

  test("a sound to be made is passed on, not failed", async () => {
    expect(await run({ from: "made", prompt: "a whoosh", seconds: 2, loops: false, take: 1 })).toMatchObject([{ ok: false, declined: true }]);
  });
});
