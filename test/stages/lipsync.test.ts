import { describe, expect, test } from "bun:test";
import stage from "@stages/lipsync/stage.ts";

/** One mouth track a beat, from that beat's narration and its word timings. */
describe("lipsync stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("lipsync");
    expect(stage.upstream).toEqual(["tts", "stt"]);
  });

  const ctx = { seed: 7, request: { canvas: { width: 320, height: 240, fps: 30 } } } as never;
  const upstream = [
    { stage: "tts", unitId: "tts-0001", out: { audioPath: "/a/1.wav", durationMs: 2000, sampleRate: 24000 } },
    { stage: "tts", unitId: "tts-0000", out: { audioPath: "/a/0.wav", durationMs: 1000, sampleRate: 24000 } },
    { stage: "stt", unitId: "stt-0000", out: { words: [{ word: "hi", startMs: 100, endMs: 400 }] } },
  ] as never;

  test("a unit a beat, in beat order, ids stable, at the canvas frame rate", async () => {
    const units = await stage.plan(upstream, ctx);
    expect(units.map((u) => u.unitId)).toEqual(["lipsync-0000", "lipsync-0001"]);
    expect(units[0]!.input).toEqual({ audioPath: "/a/0.wav", fps: 30, words: [{ startMs: 100, endMs: 400 }] });
  });

  test("a beat with no timings is planned on loudness alone, not dropped", async () => {
    const units = await stage.plan(upstream, ctx);
    expect(units[1]!.input.words).toBeUndefined();
  });
});
