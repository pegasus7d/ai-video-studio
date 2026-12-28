import { expect, test } from "bun:test";
import { buildTimeline, type ComposeInput } from "@stages/compose/build.ts";
import compose from "@stages/compose/stage.ts";
import image from "@stages/image/stage.ts";
import video from "@stages/video/stage.ts";

/** An episode's scene (ADR 0056): stills that are never painted, beside shots that are. */
const shot = (over: object) => ({ prompt: "p", about: "a", refs: ["/r/one.png", "/r/face.png"], start: "/r/one.png", ...over });
const beats = [
  { index: 10, text: "a slow push", shot: shot({ still: true, seconds: 3, talk: {} }) },
  { index: 20, text: "डरो मत।", shot: shot({ talk: { voice: "Jon", keys: ["मत"] } }) },
  { index: 30, text: "मैं आऊँगी।", shot: shot({ still: true, talk: { voice: "Asha" } }) },
  { index: 40, text: "she turns", shot: shot({ seconds: 5, talk: {} }) },
];
const ctx = { seed: 0, artifactsDir: "/s", report: () => {}, request: { animate: "off", language: "hi", fixtureDir: "", edits: { shots: {}, captions: {} }, canvas: { width: 1920, height: 1080, fps: 24 } } } as never;
const made = [
  { stage: "beats", unitId: "beats-0000", out: { beats } },
  ...[10, 20, 30, 40].map((i) => ({ stage: "image", unitId: `image-00${i}`, out: { imagePath: `/s/i/${i}.png`, width: 1920, height: 1080 } })),
  ...[20, 30].map((i) => ({ stage: "tts", unitId: `tts-00${i}`, out: { audioPath: `/s/a/${i}.wav`, durationMs: 2000, sampleRate: 24000 } })),
];
const clips = [20, 40].map((i) => ({ stage: "video", unitId: `video-00${i}`, out: { clipPath: `/s/v/${i}.mp4`, durationMs: 2000, frames: 48 } }));

test("the still of a shot is the picture it opens on, not its last reference", async () => {
  expect((await image.plan([made[0]] as never, ctx)).map((u) => u.input.still)).toEqual(Array(4).fill("/r/one.png"));
});
test("only TALK and ACT are painted, and an ACT is as long as the plan says", async () => {
  const units = await video.plan(made as never, ctx);
  expect(units.map((u) => [u.unitId, u.input.durationMs])).toEqual([["video-0020", 5300], ["video-0040", 5000]]);
});
test("another take of one shot moves its seed, and no other shot's", async () => {
  const seeds = async (take?: number) => (await video.plan([{ ...made[0], out: { beats: beats.map((b) => (b.index === 40 && take !== undefined ? { ...b, shot: { ...b.shot, take } } : b)) } }, ...made.slice(1)] as never, ctx)).map((u) => u.seed);
  const [first, second] = [await seeds(), await seeds(2)];
  expect(second[0]).toBe(first[0]!);
  expect(second[1]).not.toBe(first[1]!);
});
test("a still is held for its seconds; a line over one is heard, with air round it", async () => {
  const [u] = await compose.plan([...made, ...clips] as never, ctx);
  const t = buildTimeline(u!.input as ComposeInput);
  const at = (id: string) => t.segments[0]!.shots.filter((s) => s.id.startsWith(id)).reduce((n, s) => n + s.durationMs, 0);
  expect(at("shot-0010")).toBe(3000);
  expect(at("shot-0030")).toBe(600 + 2000 + 500);
  const line = t.audio.find((a) => a.id === "nar-0030")!;
  expect(line.startMs).toBe(3000 + 2000 + 600);
  expect(t.audio.some((a) => a.id === "nar-0020")).toBe(false);
});
test("with nothing painted (a dry run) every line is heard over its picture", async () => {
  const [u] = await compose.plan(made as never, ctx);
  expect(buildTimeline(u!.input as ComposeInput).audio.map((a) => a.id)).toEqual(["nar-0020", "nar-0030"]);
});
