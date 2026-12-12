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

  test("the animated shot loops its clip for the whole shot, with the shot's camera move ON the clip; the still stays underneath", () => {
    const t = film(input([beat(0, { animation: { assetId: "anim-0000", durationMs: 1542 } }), beat(1)]));
    if (t.version !== 2) throw new Error("expected v2");
    const [first, second] = t.segments[0]!.shots;
    const clip = first!.elements.find((e) => e.kind === "video");
    expect(clip).toMatchObject({ assetId: "anim-0000", startMs: 0, durationMs: first!.durationMs, loop: true, rate: 1, keepAudio: false, fit: "cover", frame: { x: 0, y: 0, w: 1, h: 1 } });
    const stills = first!.elements.filter((e) => e.kind === "image");
    // One still, under the clip for the whole shot: the fallback layer. No "-after" handoff.
    expect(stills.map((e) => [e.startMs, e.durationMs])).toEqual([[0, first!.durationMs]]);
    expect(stills[0]!.z).toBeLessThan(clip!.z);
    const move = stills[0]!.kind === "image" ? stills[0]!.kenBurns : undefined;
    expect(move).toBeDefined();
    expect(clip!.kind === "video" ? clip!.kenBurns : undefined).toEqual(move);
    expect(second!.elements.map((e) => e.kind)).toEqual(["image"]);
    expect(requirements(t).has("video")).toBe(true);
  });

  test("consecutive shots sharing one clip merge into one continuous shot with one camera move", () => {
    const anim = { assetId: "anim-0000", durationMs: 1542 };
    const i = { ...input([beat(0, { animation: anim }), beat(1, { animation: anim, held: true }), beat(2)]),
      assets: { "nar-0": "0.wav", "nar-1": "1.wav", "nar-2": "2.wav", "img-0": "0.png", "img-1": "0.png", "img-2": "2.png", "anim-0000": "a0.mp4" } };
    const t = film(i);
    if (t.version !== 2) throw new Error("expected v2");
    const shots = t.segments[0]!.shots;
    // shot-0001 is gone into shot-0000; shot-0002 (with its tail) is long enough to be split into moves.
    expect(shots.map((s) => s.id).filter((id) => !/-m\d+$/u.test(id))).toEqual(["shot-0000", "shot-0002"]);
    expect(shots[0]!.durationMs).toBe(4300 + 4000);
    const clips = shots[0]!.elements.filter((e) => e.kind === "video");
    expect(clips.map((e) => [e.startMs, e.durationMs])).toEqual([[0, 8300]]);
    // The narration is untouched: two tracks where they were.
    expect(t.audio.filter((a) => a.role === "narration").map((a) => a.startMs)).toEqual([300, 4300, 8300]);
  });

  test("a cut animated beat leaves no clip behind", () => {
    const i = { ...input([beat(0, { animation: { assetId: "anim-0000", durationMs: 6300 } }), beat(1)]), edits: { shots: { "shot-0000": { cut: true as const } }, captions: {} } };
    expect(film(i)).toEqual(buildTimeline(i));
  });
});
