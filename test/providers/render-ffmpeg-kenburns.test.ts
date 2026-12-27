import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { PART_SHOTS, renderParts } from "@shared/render-parts.ts";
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

const params = { crf: 18, preset: "medium", fit: "cover" as const, captionMode: "plain" as const, brand: "neutral" };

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

/**
 * ffmpeg opens every picture of a graph at once, each scaled to twice the canvas: 350 shots
 * took 12.6 GB and ran at 0.14 of real time (2026-12-27), 25 took 1.8 GB at 0.55.
 */
describe("a long film", () => {
  const n = PART_SHOTS * 2 + 3, ms = 140;
  const long = TimelineV1.parse({
    ...timeline, canvas: { width: 160, height: 90, fps: 30 },
    segments: [{ ...timeline.segments[0]!, durationMs: n * ms,
      shots: Array.from({ length: n }, (_, i) => ({ ...timeline.segments[0]!.shots[0]!, id: `shot-${i}`, startMs: i * ms, durationMs: ms })),
      captions: [{ text: "first", startMs: 0, endMs: 100 }, { text: "later", startMs: PART_SHOTS * ms + 20, endMs: PART_SHOTS * ms + 120 }] }],
    audio: [0, 3000].map((startMs, i) => ({ id: `n${i}`, assetId: "nar-0", role: "narration" as const, startMs, gainDb: 0 })),
  });

  test("is drawn in parts: every shot once, in order, each part from its own zero, its captions with it", () => {
    const parts = renderParts(long);
    expect(parts.map((p) => p.segments[0]!.shots.length)).toEqual([PART_SHOTS, PART_SHOTS, 3]);
    expect(parts.flatMap((p) => p.segments[0]!.shots.map((s) => s.id))).toEqual(long.segments[0]!.shots.map((s) => s.id));
    expect(parts.every((p) => p.segments[0]!.shots[0]!.startMs === 0 && p.audio.length === 0)).toBe(true);
    expect(parts[1]!.segments[0]!.captions).toEqual([{ text: "later", startMs: 20, endMs: 120 }]);
    expect(renderParts(TimelineV1.parse(timeline))).toHaveLength(1);
  });

  test("comes out whole: every frame, and its sound to the end", async () => {
    const { path: ffmpeg } = await resolveFfmpeg();
    for (const d of ["image", "tts"]) mkdirSync(join(dir, d), { recursive: true });
    await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "testsrc=s=160x90", "-frames:v", "1", join(dir, "image/0.png")]);
    await runOrThrow(ffmpeg, ["-y", "-f", "lavfi", "-i", "sine=d=2", join(dir, "tts/0.wav")]);
    const out: UnitResult<StageOut<"render">>[] = [];
    for await (const r of provider.run([unit({ timeline: long })], { ...params, preset: "ultrafast" }, ctx)) out.push(r);
    if (out[0]?.ok !== true) throw new Error(JSON.stringify(out));
    const probe = await runOrThrow(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,nb_read_frames,duration", "-of", "json", out[0].out.videoPath]);
    const { streams } = JSON.parse(probe.stdout) as { streams: Array<{ codec_type: string; nb_read_frames: string; duration: string }> };
    const video = streams.find((s) => s.codec_type === "video")!, audio = streams.find((s) => s.codec_type === "audio")!;
    expect(Number(video.nb_read_frames)).toBe(n * Math.round((ms / 1000) * 30));
    expect(Math.abs(Number(video.duration) - Number(video.nb_read_frames) / 30)).toBeLessThan(0.05);
    expect(Number(audio.duration)).toBeCloseTo(5, 0);
  }, 30_000); // a real render of 51 shots: 2.7 to 7.2 s on a busy Mac, and the default is 5
});
