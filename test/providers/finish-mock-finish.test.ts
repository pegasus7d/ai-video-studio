import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunContext } from "@core/run-context.ts";
import provider from "@providers/finish/mock-finish.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-mock-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const ctx: RunContext = {
  runId: "run_1", projectId: "p1", formatId: "long", workDir: dir, artifactsDir: dir, seed: 0,
  artifactPath: (stage, unitId, inputHash, ext) => join(dir, stage, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
  signal: new AbortController().signal,
  request: { topic: "t", targetMinutes: 1, sources: "", language: "en", edits: { shots: {}, captions: {} }, animate: "hero", canvas: { width: 640, height: 360, fps: 30 }, fixtureDir: "" },
  providersFor: () => [], paramsFor: () => ({}), report: () => {}, recordLlm: () => {},
};

describe("mock/finish", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("finish");
    expect(provider.meta.id).toBe("mock/finish");
  });
  test("a new clip that keeps what the old one held and says the pass it went through", async () => {
    const clip = join(dir, "in.mp4");
    writeFileSync(clip, "mock clip: a fox runs\n");
    const input = { clipPath: clip, prompt: "a fox runs", references: [clip] };
    const out = [];
    for await (const r of provider.run([{ unitId: "finish-2-000", input, inputHash: "abcdefabcdef00", seed: 1 }], provider.params.parse({ scale: 4 }), ctx)) out.push(r);
    const r = out[0]!;
    if (!r.ok) throw new Error(r.error);
    expect(r.out.clipPath).not.toBe(clip);
    expect(r.out.width).toBe(2560);
    expect(readFileSync(r.out.clipPath, "utf8")).toBe("mock clip: a fox runs\nfinished x4 as finish-2-000\n");
  });
});
