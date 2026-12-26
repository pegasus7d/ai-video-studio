import { describe, expect, test } from "bun:test";
import stage from "@stages/compose/stage.ts";

/** A 3D subject's clip plays in its shot whatever the animate level (ADR 0033): the still under it is an empty place. */
const subject = { asset: "bird", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" };
const upstream = [
  { stage: "beats", unitId: "beats-0000", out: { beats: [{ index: 0, text: "a" }, { index: 1, text: "b", subject }] } },
  ...[0, 1].flatMap((i) => [
    { stage: "image", unitId: `image-000${i}`, out: { imagePath: `/art/i/${i}.png`, width: 720, height: 1280 } },
    { stage: "tts", unitId: `tts-000${i}`, out: { audioPath: `/art/a/${i}.wav`, durationMs: 3000, sampleRate: 24000 } },
    { stage: "video", unitId: `video-000${i}`, out: { clipPath: `/art/v/${i}.mp4`, durationMs: 3200 } },
  ]),
] as never;
const ctx = (animate: string) => ({ seed: 0, artifactsDir: "/art", request: { animate, language: "en", edits: { shots: {}, captions: {} }, canvas: { width: 1080, height: 1920, fps: 30 } } }) as never;

describe("compose with a 3D subject", () => {
  test("off: only the cast shot plays its clip; hero: the opening one too", async () => {
    const of = async (level: string) => (await stage.plan(upstream, ctx(level)))[0]!.input.beats.map((b) => (b as { animation?: { assetId: string } }).animation?.assetId);
    expect(await of("off")).toEqual([undefined, "anim-0001"]);
    expect(await of("hero")).toEqual(["anim-0000", "anim-0001"]);
  });
});
