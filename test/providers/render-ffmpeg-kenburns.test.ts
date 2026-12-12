import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/render/ffmpeg-kenburns.ts";
import { TimelineV1 } from "@core/timeline.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import type { RunContext } from "@core/run-context.ts";
import type { UnitResult, WorkUnit } from "@core/provider.ts";
import type { StageIn, StageOut } from "@core/stage-kinds.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-ffrender-"));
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

const params = { crf: 18, preset: "medium", captions: true, fit: "cover" as const, captionMode: "plain" as const, brand: "neutral" };

describe("ffmpeg/kenburns on IR v2", () => {
  /**
   * The honest refusal of ADR 0017: a film this renderer cannot draw is a failed unit
   * naming what it needs and who can draw it, so the chain falls through to the
   * browser — never a render with the crossfade silently turned into a cut.
   */
  test("a timeline with a crossfade yields ok:false naming transitions and browser/hyperframes", async () => {
    const v2 = upgrade(TimelineV1.parse({ ...timeline, segments: [{ ...timeline.segments[0]!, durationMs: 2000,
      shots: [timeline.segments[0]!.shots[0]!, { ...timeline.segments[0]!.shots[0]!, id: "shot-1", startMs: 1000 }] }] }));
    const seg = v2.segments[0]!;
    const faded = { ...v2, segments: [{ ...seg, shots: [seg.shots[0]!, { ...seg.shots[1]!, transitionIn: { kind: "crossfade" as const, durationMs: 400 } }] }] };
    const out: UnitResult<StageOut<"render">>[] = [];
    for await (const r of provider.run([unit({ timeline: faded })], params, ctx)) out.push(r);
    expect(out[0]?.ok).toBe(false);
    if (out[0]?.ok === false) {
      expect(out[0].error).toContain("transitions");
      expect(out[0].error).toContain("browser/hyperframes");
    }
  });
});
