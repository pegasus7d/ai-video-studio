import { describe, expect, test } from "bun:test";
import { TimelineV2 } from "@core/timeline.ts";
import { placements, sourceFrameAt } from "@shared/footage.ts";
import compose from "@stages/compose/stage.ts";
import image from "@stages/image/stage.ts";
import video from "@stages/video/stage.ts";

/** A film of painted shots (ADR 0043) through its stages: each clip plays once, whole, with its own sound, the voice over it. */
const shot = (n: number) => ({ prompt: `p${n}`, about: `a${n}`, refs: ["/art/refs/juno.jpg", "/art/refs/park.jpg"] });
const beats = [0, 1, 2].map((index) => ({ index, text: `line ${index}`, shot: shot(index) }));
const at = { stage: "beats", unitId: "beats-0000", out: { beats } };
const made = [0, 1, 2].flatMap((i) => [
  { stage: "image", unitId: `image-000${i}`, out: { imagePath: `/art/i/${i}.jpg`, width: 720, height: 1280 } },
  { stage: "tts", unitId: `tts-000${i}`, out: { audioPath: `/art/a/${i}.wav`, durationMs: 5000, sampleRate: 24000 } },
]);
const clips = [0, 1, 2].map((i) => ({ stage: "video", unitId: `video-000${i}`, out: { clipPath: `/art/v/${i}.mp4`, durationMs: 7291, frames: 175 } }));
const ctx = (shots: object = {}) => ({ seed: 0, report: () => {}, artifactsDir: "/art", artifactPath: () => `${process.env["TMPDIR"] ?? "/tmp"}/shots-timeline.json`,
  request: { animate: "off", language: "en", edits: { shots, captions: {} }, canvas: { width: 1080, height: 1920, fps: 24 } } }) as never;

test("image: the still under a painted shot is its place, not a picture to draw", async () => {
  expect((await image.plan([at] as never, ctx()))[0]!.input.still).toBe("/art/refs/park.jpg");
  const plain = { stage: "beats", unitId: "beats-0000", out: { beats: [{ index: 0, text: "a", imagePrompt: "a cliff" }] } };
  expect((await image.plan([plain] as never, ctx()))[0]!.input).toEqual({ prompt: "a cliff", width: 1080, height: 1920 }); // no new key: old stills are reused
});

describe("video: a painted shot is made at any animate level", () => {
  test("from its own prompt and pictures, as long as its line, with the lead-in on the first and the hold on the last", async () => {
    const units = await video.plan([at, ...made] as never, ctx());
    expect(units.map((u) => u.input.durationMs)).toEqual([5300, 5000, 7000]);
    expect(units[1]!.input).toMatchObject({ prompt: "p1", about: "a1", refs: shot(1).refs });
  });
  test("and longer when a person asked for a longer shot", async () => {
    expect((await video.plan([at, ...made] as never, ctx({ "shot-0001": { seconds: 9 } })))[1]!.input.durationMs).toBe(9000);
  });
});

describe("compose: painted shots", () => {
  const film = async (shots: object = {}) => {
    const units = await compose.plan([at, ...made, ...clips] as never, ctx(shots));
    for await (const r of compose.run!(units, ctx(shots))) { if (!r.ok) throw new Error(r.error); return TimelineV2.parse(r.out.timeline); }
    throw new Error("no film");
  };
  test("play once from their first frame to their last: no loop, no camera move, no frame lost at a cut", async () => {
    const t = await film();
    const shots = t.segments[0]!.shots;
    expect(shots.map((s) => s.id)).toEqual(["shot-0000", "shot-0001", "shot-0002"]);
    for (const [n, s] of shots.entries()) {
      const clip = s.elements.find((e) => e.kind === "video")!;
      if (clip.kind !== "video") throw new Error("no clip");
      expect([clip.loop, clip.keepAudio, clip.kenBurns]).toEqual([false, true, undefined]);
      const placed = placements(t)[n]!;
      const frames = Array.from({ length: 175 }, (_, f) => sourceFrameAt(placed, (n * 175 + f) / 24, 24));
      expect(frames).toEqual(Array.from({ length: 175 }, (_, f) => f));
    }
    expect(t.segments[0]!.durationMs).toBe(21875);
  });
  test("keep their own sound, under the voice", async () => {
    const t = await film();
    const own = t.audio.filter((a) => a.role === "source");
    expect(own.map((a) => [a.assetId, a.startMs])).toEqual([["anim-0000", 0], ["anim-0001", 7291], ["anim-0002", 14583]]);
    expect(own.every((a) => a.gainDb < 0)).toBe(true);
    expect(t.audio.filter((a) => a.role === "narration").map((a) => a.startMs)).toEqual([300, 7291, 14583]);
  });
  test("a shot a person made shorter ends there, its sound too", async () => {
    const t = await film({ "shot-0001": { seconds: 6 } });
    expect(t.segments[0]!.shots[1]!.durationMs).toBe(6000);
    expect(t.audio.find((a) => a.assetId === "anim-0001")!.outMs).toBe(6000);
  });
});
