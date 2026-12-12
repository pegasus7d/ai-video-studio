import { describe, expect, test } from "bun:test";
import { TimelineV2 } from "@core/timeline.ts";
import { wordStart } from "@shared/sync-points.ts";
import { buildDemo, type DemoInput } from "@stages/compose/demo.ts";

/**
 * Plan 07 S8: a click lands on the word that names it. The narration says "Export"
 * and the cursor clicks then — not "about then", not where the step was scripted.
 */
const words = [
  { word: "First,", startMs: 300, endMs: 620 },
  { word: "open", startMs: 640, endMs: 900 },
  { word: "the", startMs: 910, endMs: 1000 },
  { word: "File", startMs: 1010, endMs: 1400 },
  { word: "menu.", startMs: 1410, endMs: 1900 },
  { word: "Then", startMs: 2600, endMs: 2850 },
  { word: "press", startMs: 2860, endMs: 3100 },
  { word: "Export.", startMs: 3120, endMs: 3700 },
  { word: "Export", startMs: 5200, endMs: 5600 },
  { word: "again.", startMs: 5610, endMs: 6000 },
];

describe("a cue resolves to the start of the word that says it", () => {
  test("case and punctuation do not matter", () => {
    expect(wordStart(words, "export")).toBe(3120);
    expect(wordStart(words, "File menu")).toBe(1010);
  });
  test("from a time on: the second 'Export' is a different word", () => {
    expect(wordStart(words, "Export", 3121)).toBe(5200);
  });
  test("a cue nobody says is undefined, never a guess", () => {
    expect(wordStart(words, "Share")).toBeUndefined();
  });
});

const fps = 30;
const input: DemoInput = {
  canvas: { width: 1280, height: 720, fps },
  narration: { assetId: "nar", durationMs: 6400 },
  words,
  steps: [
    { screen: "shot-1", point: { x: 0.1, y: 0.08 }, cue: "File" },
    { screen: "shot-2", point: { x: 0.2, y: 0.08 }, cue: "Export", label: "Export" },
  ],
  assets: { nar: "tts/nar.wav", "shot-1": "capture/1.png", "shot-2": "capture/2.png" },
};

describe("the demo fold", () => {
  const t = TimelineV2.parse(buildDemo(input));
  const seg = t.segments[0]!;
  const placed = [...seg.shots.flatMap((s) => s.elements.map((e) => ({ e, at: s.startMs + e.startMs }))),
    ...seg.overlays.map((e) => ({ e, at: e.startMs }))];
  const clicks = placed.filter(({ e }) => e.kind === "block" && e.blockId === "cursor")
    .map(({ e, at }) => at + (e.kind === "block" ? e.sync["click"] ?? -1 : -1));

  test("a click cued to 'Export' lands on that word's start ± 1 frame", () => {
    expect(Math.abs(clicks[1]! - 3120)).toBeLessThanOrEqual(1000 / fps);
    expect(Math.abs(clicks[0]! - 1010)).toBeLessThanOrEqual(1000 / fps);
  });

  test("one shot a step, abutting from zero to the end of the narration", () => {
    expect(seg.shots.map((s) => s.elements.flatMap((e) => (e.kind === "block" && e.blockId === "focus-zoom"
      ? [e.tracks["screen"]] : [])))).toEqual([["shot-1"], ["shot-2"]]);
    expect(seg.shots[0]!.startMs).toBe(0);
    expect(seg.shots[1]!.startMs).toBe(seg.shots[0]!.durationMs);
    expect(seg.durationMs).toBeGreaterThanOrEqual(6400);
  });

  test("the zoom has reached its hold by the click", () => {
    const zoom = seg.shots[1]!.elements.find((e) => e.kind === "block" && e.blockId === "focus-zoom");
    const shotStart = seg.shots[1]!.startMs;
    expect(zoom?.kind === "block" && shotStart + (zoom.sync["zoom"] ?? 0) + 600).toBeLessThanOrEqual(3120);
  });

  test("the narration plays and is captioned", () => {
    expect(t.audio.map((a) => [a.assetId, a.role])).toEqual([["nar", "narration"]]);
    expect(seg.captions.cues.length).toBeGreaterThan(0);
  });

  test("a cue the narration never says is refused, naming it", () => {
    expect(() => buildDemo({ ...input, steps: [{ screen: "shot-1", point: { x: 0.5, y: 0.5 }, cue: "Share" }] }))
      .toThrow(/Share/u);
  });
});
