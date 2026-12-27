import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunContext } from "@core/run-context.ts";
import provider from "@providers/video/mock-video.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-mock-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const ctx: RunContext = {
  runId: "run_1", projectId: "p1", formatId: "long", workDir: dir, artifactsDir: dir, seed: 0,
  artifactPath: (stage, unitId, inputHash, ext) => join(dir, stage, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
  signal: new AbortController().signal,
  request: { topic: "t", targetMinutes: 1, sources: "", language: "en", edits: { shots: {}, captions: {} }, animate: "hero", canvas: { width: 640, height: 360, fps: 30 }, fixtureDir: "" },
  providersFor: () => [], paramsFor: () => ({}), report: () => {}, recordLlm: () => {},
};

describe("mock/video", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("video");
    expect(provider.meta.id).toBe("mock/video");
  });
  test("one clip a unit, as long as it was asked to be, with its prompt in the file", async () => {
    writeFileSync(join(dir, "still.png"), "");
    const input = { imagePath: join(dir, "still.png"), prompt: "a fox runs", durationMs: 1200, width: 640, height: 360 };
    const out = [];
    for await (const r of provider.run([{ unitId: "video-000", input, inputHash: "abcdefabcdef00", seed: 1 }], {}, ctx)) out.push(r);
    expect(out).toHaveLength(1);
    const r = out[0]!;
    if (!r.ok) throw new Error(r.error);
    expect(r.out.durationMs).toBe(1200);
    expect(readFileSync(r.out.clipPath, "utf8")).toContain("a fox runs");
  });
});
