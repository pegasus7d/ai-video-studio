import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/render/mock.ts";
import { TimelineV1 } from "@core/timeline.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import type { RunContext } from "@core/run-context.ts";
import type { UnitResult, WorkUnit } from "@core/provider.ts";
import type { StageIn, StageOut } from "@core/stage-kinds.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-mockrender-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ctx: RunContext = {
  runId: "run_1", projectId: "p1", formatId: "long",
  workDir: dir, artifactsDir: dir, seed: 0,
  artifactPath: (stage, unitId, inputHash, ext) =>
    join(dir, stage, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
  signal: new AbortController().signal,
  request: { topic: "t", targetMinutes: 1, sources: "", language: "en", edits: { shots: {}, captions: {} }, animate: "hero", canvas: { width: 1920, height: 1080, fps: 30 }, fixtureDir: "" },
  providersFor: () => [],
  paramsFor: () => ({}),
  report: () => {},
  recordLlm: () => {},
};

const timeline = {
  version: 1 as const,
  canvas: { width: 1920, height: 1080, fps: 30 },
  assets: { "img-0": "image/0.png", "nar-0": "tts/0.wav" },
  segments: [{
    id: "body", kind: "body" as const, startMs: 0, durationMs: 1000,
    shots: [{ id: "shot-0", assetId: "img-0", startMs: 0, durationMs: 1000,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.88, h: 0.88 } }],
    captions: [{ text: "hi", startMs: 0, endMs: 500 }],
  }],
  audio: [{ id: "nar-0", assetId: "nar-0", role: "narration" as const, startMs: 0, gainDb: 0 }],
};

const unit = (input: unknown): WorkUnit<StageIn<"render">> => ({
  unitId: "render-0000", input: input as StageIn<"render">, inputHash: "h", seed: 0,
});

async function collect(input: unknown): Promise<UnitResult<StageOut<"render">>[]> {
  const out: UnitResult<StageOut<"render">>[] = [];
  for await (const r of provider.run([unit(input)], {}, ctx)) out.push(r);
  return out;
}

describe("mock/render", () => {
  test("needs no ffmpeg, so CI can run the mock profile on a bare machine", () => {
    expect(provider.meta.backend).toBe("mock");
    expect(provider.meta.ramGB).toBe(0);
  });

  test("accepts a valid timeline and reports the summed duration", async () => {
    const [res] = await collect({ timeline });
    expect(res?.ok).toBe(true);
    if (res?.ok !== true) return;
    expect(res.out.durationMs).toBe(1000);
  });

  test("writes a summary of what a real render would have consumed", async () => {
    const [res] = await collect({ timeline });
    if (res?.ok !== true) return;
    const summary = JSON.parse(readFileSync(res.out.videoPath, "utf8")) as Record<string, unknown>;
    expect(summary["shots"]).toEqual(["img-0"]);
    expect(summary["captionCount"]).toBe(1);
    expect(summary["audioTracks"]).toBe(1);
  });

  test("takes a v2 too, and records its version and what it needs", async () => {
    const v2 = {
      ...upgrade(TimelineV1.parse(timeline)),
      segments: upgrade(TimelineV1.parse(timeline)).segments.map((seg) => ({
        ...seg, captions: { ...seg.captions, style: "pop" as const },
      })),
    };
    const [res] = await collect({ timeline: v2 });
    expect(res?.ok).toBe(true);
    if (res?.ok !== true) return;
    const summary = JSON.parse(readFileSync(res.out.videoPath, "utf8")) as Record<string, unknown>;
    expect(summary["version"]).toBe(2);
    expect(summary["requirements"]).toEqual(["captionMotion"]);
    expect(summary["shots"]).toEqual(["img-0"]);
    expect(summary["captionCount"]).toBe(1);
  });

  test("FAILS on an invalid timeline — that assertion is the whole point of this provider", async () => {
    const first = timeline.segments[0];
    if (first === undefined) throw new Error("fixture");
    const shot = first.shots[0];
    if (shot === undefined) throw new Error("fixture");
    const broken = { ...timeline, segments: [{ ...first, shots: [{ ...shot, assetId: "img-missing" }] }] };
    const [res] = await collect({ timeline: broken });
    expect(res?.ok).toBe(false);
    if (res?.ok === false) expect(res.error).toContain("img-missing");
  });
});
