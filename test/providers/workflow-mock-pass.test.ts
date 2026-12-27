import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunContext } from "@core/run-context.ts";
import provider from "@providers/workflow/mock-pass.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-mock-pass-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const ctx = { artifactPath: (stage: string, unitId: string, hash: string, ext: string) => join(dir, stage, `${unitId}-${hash.slice(0, 12)}.${ext}`) } as unknown as RunContext;
const go = async (input: { file: string; medium: "picture" | "clip" | "sound" }, medium: "picture" | "clip" | "sound") => {
  const out = [];
  for await (const r of provider.run([{ unitId: "workflow-1-000", input, inputHash: "abcdefabcdef00", seed: 1 }], provider.params.parse({ medium }), ctx)) out.push(r);
  return out[0]!;
};

describe("mock/pass", () => {
  test("declares the stage its directory implies, and the medium it passes", () => {
    expect([provider.meta.stage, provider.meta.id]).toEqual(["workflow", "mock/pass"]);
    expect(provider.passes?.(provider.params.parse({ medium: "picture" }))).toBe("picture");
  });
  test("a clip comes back as a new file under clipPath, marked", async () => {
    writeFileSync(join(dir, "in.mp4"), "mock clip: a fox\n");
    const r = await go({ file: join(dir, "in.mp4"), medium: "clip" }, "clip");
    if (!r.ok) throw new Error(r.error);
    expect(readFileSync(r.out.clipPath!, "utf8")).toBe("mock clip: a fox\npassed as workflow-1-000\n");
  });
  test("a picture is copied as it is, under imagePath", async () => {
    writeFileSync(join(dir, "p.png"), "PNG");
    const r = await go({ file: join(dir, "p.png"), medium: "picture" }, "picture");
    if (!r.ok) throw new Error(r.error);
    expect([readFileSync(r.out.imagePath!, "utf8"), r.out.clipPath]).toEqual(["PNG", undefined]);
  });
  test("the wrong kind of thing is an error in words", async () => {
    const r = await go({ file: join(dir, "p.png"), medium: "picture" }, "clip");
    expect(!r.ok && r.error).toBe("this pass works on a clip, and was given a picture");
  });
});
