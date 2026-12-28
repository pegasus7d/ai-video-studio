import { expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";
import stage from "@stages/check/stage.ts";

const beat = (index: number, seconds: number) => ({ index, text: "t", imageAsset: `img-${index}`, words: [], seconds });
const timeline = buildTimeline({ canvas: { width: 1920, height: 1080, fps: 24 }, beats: [beat(10, 3), beat(20, 9), beat(30, 2)], assets: { "img-10": "a", "img-20": "b", "img-30": "c" } });
const made = [
  { stage: "beats", unitId: "beats-0000", out: { beats: [10, 20, 30].map((index) => ({ index, text: "t", shot: { prompt: "p", about: `about ${index}`, refs: ["/r"] } })) } },
  { stage: "compose", unitId: "compose-0000", out: { timelinePath: "/t", timeline } },
  { stage: "video", unitId: "video-0020", out: { clipPath: "/v/20.mp4", durationMs: 9000, frames: 216 } },
  { stage: "render", unitId: "render-0000", out: { videoPath: "/f.mp4", durationMs: 14_000, bytes: 1 } },
] as never;

test("one unit: the film, where each shot of the plan is in it, and what the painted ones were asked to show", async () => {
  const units = await stage.plan(made, { seed: 0 } as never);
  expect(units.map((u) => [u.unitId, u.input])).toEqual([["check-0000", {
    videoPath: "/f.mp4", shots: [
      { index: 10, startMs: 0, durationMs: 3000 },
      { index: 20, startMs: 3000, durationMs: 9000, painted: { clipPath: "/v/20.mp4", about: "about 20" } },
      { index: 30, startMs: 12_000, durationMs: 2000 },
    ],
  }]]);
});
test("without a finished film there is nothing to check, and it says so", () => {
  expect(stage.plan([], { seed: 0 } as never)).rejects.toThrow("no finished film");
});
