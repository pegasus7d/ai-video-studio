import { describe, expect, test } from "bun:test";
import { requirements } from "@core/timeline-upgrade.ts";
import { buildTimeline, type ComposeBeat, type ComposeInput } from "@stages/compose/build.ts";
import { withAnimation } from "@stages/compose/animate.ts";

/**
 * An animated beat (ADR 0027): its shot plays the image-to-video clip full frame, over
 * the still it starts on. A beat without a clip keeps its still and its camera move —
 * which is also the fallback when the model is missing or a clip failed.
 */
const beat = (index: number, over: Partial<ComposeBeat> = {}): ComposeBeat => ({
  index, text: `beat ${index}`, audioAsset: `nar-${index}`, audioDurationMs: 4000, imageAsset: `img-${index}`,
  words: [], ...over,
});
const input = (beats: ComposeBeat[]): ComposeInput => ({
  canvas: { width: 1920, height: 1080, fps: 30 }, leadInMs: 300, tailMs: 2000,
  assets: { "nar-0": "0.wav", "nar-1": "1.wav", "img-0": "0.png", "img-1": "1.png", "anim-0000": "a0.mp4" },
  beats,
});
const film = (i: ComposeInput) => withAnimation(buildTimeline(i), i);

describe("withAnimation", () => {
  test("no beat animated: the film is exactly the still film", () => {
    const i = input([beat(0), beat(1)]);
    expect(film(i)).toEqual(buildTimeline(i));
  });

  test("the animated shot plays its clip full frame over its still; the other shot is untouched", () => {
    const t = film(input([beat(0, { animation: { assetId: "anim-0000", durationMs: 6300 } }), beat(1)]));
    if (t.version !== 2) throw new Error("expected v2");
    const [first, second] = t.segments[0]!.shots;
    const clip = first!.elements.find((e) => e.kind === "video");
    expect(clip).toMatchObject({ assetId: "anim-0000", startMs: 0, durationMs: first!.durationMs, rate: 1, keepAudio: false, fit: "cover", frame: { x: 0, y: 0, w: 1, h: 1 } });
    const still = first!.elements.find((e) => e.kind === "image");
    expect(still?.z).toBeLessThan(clip!.z);
    // The clip starts on the still, so the still under it holds rather than moving away.
    expect(still && "kenBurns" in still ? still.kenBurns : undefined).toBeUndefined();
    expect(second!.elements.map((e) => e.kind)).toEqual(["image"]);
    expect(requirements(t).has("video")).toBe(true);
  });

  test("a shot longer than its clip: the clip plays once at speed over a held still, then the still makes its camera move", () => {
    const t = film(input([beat(0, { audioDurationMs: 8000, animation: { assetId: "anim-0000", durationMs: 4000 } }), beat(1)]));
    if (t.version !== 2) throw new Error("expected v2");
    const shot = t.segments[0]!.shots[0]!;
    const clip = shot.elements.find((e) => e.kind === "video");
    expect(clip).toMatchObject({ startMs: 0, durationMs: 4000, rate: 1 });
    const stills = shot.elements.filter((e) => e.kind === "image");
    expect(stills.map((e) => [e.startMs, e.durationMs])).toEqual([[0, 4000], [4000, shot.durationMs - 4000]]);
    const [held, moving] = stills.map((e) => ("kenBurns" in e ? e.kenBurns : undefined));
    expect(held).toBeUndefined();
    expect(moving).toBeDefined();
  });

  test("a cut animated beat leaves no clip behind", () => {
    const i = { ...input([beat(0, { animation: { assetId: "anim-0000", durationMs: 6300 } }), beat(1)]), edits: { shots: { "shot-0000": { cut: true as const } }, captions: {} } };
    expect(film(i)).toEqual(buildTimeline(i));
  });
});
