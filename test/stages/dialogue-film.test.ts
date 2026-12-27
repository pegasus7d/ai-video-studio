import { describe, expect, test } from "bun:test";
import { buildTimeline, type ComposeInput } from "@stages/compose/build.ts";
import { withAnimation } from "@stages/compose/animate.ts";
import compose from "@stages/compose/stage.ts";
import image from "@stages/image/stage.ts";
import tts from "@stages/tts/stage.ts";
import video from "@stages/video/stage.ts";

/** A film whose characters talk (ADR 0044): Juno says a line, Pim answers, Juno only looks. No narrator anywhere. */
const shot = (over: object) => ({ prompt: "p", about: "a", refs: ["/r/juno.jpg", "/r/park.jpg"], ...over });
const beats = [
  { index: 0, text: "Pim, watch this!", shot: shot({ talk: { voice: "af_bella" } }) },
  { index: 1, text: "Please be careful.", shot: shot({ refs: ["/r/pim.jpg", "/r/park.jpg"], talk: { voice: "af_sky" } }) },
  { index: 2, text: "The girl grins", shot: shot({ talk: {} }) },
];
const ctx = { seed: 0, artifactsDir: "/s", report: () => {}, request: { animate: "off", language: "en", edits: { shots: {}, captions: {} }, canvas: { width: 1080, height: 1920, fps: 24 } } } as never;
const made = [
  { stage: "beats", unitId: "beats-0000", out: { beats } },
  ...[0, 1, 2].map((i) => ({ stage: "image", unitId: `image-000${i}`, out: { imagePath: `/s/i/${i}.jpg`, width: 576, height: 1008 } })),
  ...[0, 1].map((i) => ({ stage: "tts", unitId: `tts-000${i}`, out: { audioPath: `/s/a/${i}.wav`, durationMs: 1800, sampleRate: 24000 } })),
];
const painted = [
  ...[0, 1].map((i) => ({ stage: "stt", unitId: `stt-000${i}`, out: { words: [{ word: "Hello", startMs: 400, endMs: 900 }, { word: "you", startMs: 900, endMs: 1400 }] } })),
  ...[0, 1].map((i) => ({ stage: "video", unitId: `video-000${i}`, out: { clipPath: `/s/v/${i}.mp4`, durationMs: 2000, frames: 48, speech: { startMs: 300, endMs: 1700 } } })),
  { stage: "video", unitId: "video-0002", out: { clipPath: "/s/v/2.mp4", durationMs: 4458, frames: 107 } },
];

test("each line is recorded in its own character's voice, and a shot without a line is not", async () => {
  const units = await tts.plan([made[0]] as never, ctx);
  expect(units.map((u) => [u.unitId, u.input])).toEqual([
    ["tts-0000", { text: "Pim, watch this!", voice: "af_bella" }], ["tts-0001", { text: "Please be careful.", voice: "af_sky" }],
  ]);
});

test("a talking shot is painted with its recording, long enough for H3 to start late; a silent one is short", async () => {
  const units = await video.plan(made as never, ctx);
  expect(units.map((u) => u.unitId)).toEqual(["video-0000", "video-0001", "video-0002"]);
  expect(units[0]!.input).toMatchObject({ voicePath: "/s/a/0.wav", durationMs: 1800 + 3300 });
  expect(units[2]!.input.voicePath).toBeUndefined();
  expect(units[2]!.input.durationMs).toBeLessThan(4459);
});

describe("the film", () => {
  const film = async () => {
    const [u] = await compose.plan([...made, ...painted] as never, ctx);
    const input = u!.input as ComposeInput;
    const t = withAnimation(buildTimeline(input), input);
    if (t.version !== 2) throw new Error("expected v2");
    return t;
  };
  test("is its clips end to end, with no breath before the first word: the clip has its own", async () => {
    expect((await film()).segments[0]!.shots.map((s) => [s.startMs, s.durationMs])).toEqual([[0, 2000], [2000, 2000], [4000, 4458]]);
  });
  test("sounds like the clips at full loudness: the recording is never laid over them", async () => {
    expect((await film()).audio.map((a) => [a.role, a.gainDb, a.startMs])).toEqual([["source", 0, 0], ["source", 0, 2000], ["source", 0, 4000]]);
  });
  test("has its captions where H3 said the words", async () => {
    expect((await film()).segments[0]!.captions.cues).toEqual([
      { text: "Hello", startMs: 300, endMs: 1000 }, { text: "you", startMs: 1000, endMs: 1700 },
      { text: "Hello", startMs: 2300, endMs: 3000 }, { text: "you", startMs: 3000, endMs: 3700 },
    ]);
  });
});

describe("without a video model", () => {
  const film = async () => {
    const [u] = await compose.plan(made as never, ctx);
    const input = u!.input as ComposeInput;
    return withAnimation(buildTimeline(input), input);
  };
  test("nothing else says the lines, so the recordings are heard, one after the other", async () => {
    expect((await film()).audio.map((a) => [a.role, a.assetId, a.startMs])).toEqual([["narration", "nar-0000", 300], ["narration", "nar-0001", 2100]]);
  });
  test("a shot in which nobody speaks is long enough to see", async () => {
    const shots = (await film()).segments[0]!.shots;
    expect(shots.at(-1)).toMatchObject({ id: "shot-0002", startMs: 3900, durationMs: 2000 });
  });
});

test("a picture is told who speaks in it and which way they look, the same all film long; a narrated one is not", async () => {
  const units = await image.plan([made[0]] as never, ctx);
  expect(units.map((u) => u.input.speaker)).toEqual([
    { picture: "/r/juno.jpg", faces: "right" }, { picture: "/r/pim.jpg", faces: "left" }, { picture: "/r/juno.jpg", faces: "right" },
  ]);
  const narrated = { stage: "beats", unitId: "beats-0000", out: { beats: [{ index: 0, text: "a", shot: shot({}) }] } };
  expect((await image.plan([narrated] as never, ctx))[0]!.input).not.toHaveProperty("speaker");
});
