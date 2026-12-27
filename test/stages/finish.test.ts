import { describe, expect, test } from "bun:test";
import stage from "@stages/finish/stage.ts";
import compose from "@stages/compose/stage.ts";

/** ADR 0042: the clips a film kept, finished; whatever is not finished plays as it was. */
const beats = [0, 1].map((index) => ({ index, text: `line ${index}`, imagePrompt: `a harbour ${index}` }));
const upstream = [
  { stage: "beats", unitId: "beats-0000", out: { beats } },
  ...[0, 1].flatMap((i) => [
    { stage: "image", unitId: `image-000${i}`, out: { imagePath: `/art/i${i}.png`, width: 1280, height: 704, source: `s${i}` } },
    { stage: "tts", unitId: `tts-000${i}`, out: { audioPath: `/art/${i}.wav`, durationMs: 4000, sampleRate: 24000 } },
    { stage: "video", unitId: `video-000${i}`, out: { clipPath: `/art/v${i}.mp4`, durationMs: 2000 } },
  ]),
];
const ctx = { seed: 10, artifactsDir: "/art", report: () => {}, request: { animate: "all", language: "en", edits: { shots: {}, captions: {} }, canvas: { width: 1080, height: 1920, fps: 30 } } } as never;

describe("finish stage", () => {
  test("a unit for each clip, with the words and the picture it was made from", async () => {
    const units = await stage.plan(upstream as never, ctx);
    expect(units.map((u) => [u.unitId, u.input, u.seed])).toEqual([
      ["finish-0000", { clipPath: "/art/v0.mp4", prompt: "a harbour 0", references: ["/art/i0.png"] }, 10],
      ["finish-0001", { clipPath: "/art/v1.mp4", prompt: "a harbour 1", references: ["/art/i1.png"] }, 11],
    ]);
  });
  test("a painted shot is drawn again from its own H3 prompt and pictures, not the narration and the place alone (ADR 0043)", async () => {
    const shot = { prompt: "subject_definitions: <Picture 1> <Picture 2>", about: "he lands", refs: ["/art/refs/hero.jpg", "/art/refs/roof.jpg"] };
    const painted = [{ stage: "beats", unitId: "beats-0000", out: { beats: [{ index: 0, text: "line 0", shot }, beats[1]] } }, ...upstream.slice(1)];
    const units = await stage.plan(painted as never, ctx);
    expect(units.map((u) => u.input)).toEqual([
      { clipPath: "/art/v0.mp4", prompt: shot.prompt, references: shot.refs },
      { clipPath: "/art/v1.mp4", prompt: "a harbour 1", references: ["/art/i1.png"] },
    ]);
  });
  test("a film without clips has nothing to finish", async () => {
    expect(await stage.plan(upstream.filter((a) => a.stage !== "video") as never, ctx)).toEqual([]);
  });
  test("compose plays the finished clip, and the clip as it was where finishing failed", async () => {
    const finished = { stage: "finish", unitId: "finish-0000", out: { clipPath: "/art/f0.mp4", width: 704, height: 1216, done: ["look"] } };
    const [u] = await compose.plan([...upstream, finished] as never, ctx);
    expect((u!.input as { assets: Record<string, string> }).assets).toMatchObject({ "anim-0000": "f0.mp4", "anim-0001": "v1.mp4" });
  });
});
