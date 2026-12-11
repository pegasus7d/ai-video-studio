import { describe, expect, test } from "bun:test";
import { Timeline } from "@core/timeline.ts";
import { requirements } from "@core/timeline-upgrade.ts";

/**
 * Timeline v2 (plan 07 §4.0 F-ir, ADR 0017): a base track of abutting shots, overlays
 * with absolute times above it, transitions on the boundary, linked source audio.
 * Each case is a shape the IR must accept or refuse, because the IR is what a model's
 * typed values land in and the parse is the first thing that says no.
 */
const full = { x: 0, y: 0, w: 1, h: 1 };
const image = (id: string, assetId: string, durationMs: number) =>
  ({ id, kind: "image", assetId, startMs: 0, durationMs, z: 0, frame: full });
const shot = (id: string, startMs: number, durationMs: number, extra: object = {}) =>
  ({ id, startMs, durationMs, elements: [image(`${id}-img`, "img", durationMs)], ...extra });

type Over = { shots?: unknown[]; overlays?: unknown[]; audio?: unknown[]; captions?: object };
const film = (over: Over = {}) => ({
  version: 2,
  canvas: { width: 640, height: 360, fps: 30 },
  assets: { img: "a.png", clip: "c.mp4", nar: "n.wav" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: over.shots ?? [shot("a", 0, 2000), shot("b", 2000, 2000)],
    overlays: over.overlays ?? [],
    captions: { cues: [], ...over.captions },
  }],
  audio: over.audio ?? [],
});
const ok = (v: unknown) => Timeline.safeParse(v).success;
const why = (v: unknown) => Timeline.safeParse(v).error?.message ?? "";

const pip = { id: "pip", kind: "video", assetId: "clip", startMs: 1000, durationMs: 2000, z: 10,
  frame: { x: 0.65, y: 0.65, w: 0.3, h: 0.3 }, inMs: 500 };
const title = { id: "t", kind: "text", text: "Everest, 1924", role: "title", startMs: 0, durationMs: 1500, z: 20, frame: { x: 0.1, y: 0.4, w: 0.8, h: 0.2 } };
const sourceFor = (startMs = 1000, inMs = 500) =>
  ({ id: "pip-audio", assetId: "clip", role: "source", startMs, gainDb: 0, inMs, outMs: inMs + 2000, linkId: "pip" });

describe("the base track and overlays", () => {
  test("an overlay spanning two shots parses", () => {
    expect(ok(film({ overlays: [pip] }))).toBe(true);
  });

  test("a shot overlapping its neighbour still does not", () => {
    expect(why(film({ shots: [shot("a", 0, 2500), shot("b", 2000, 2000)] }))).toContain("overlap");
  });

  test("an overlay outliving its segment is refused", () => {
    expect(why(film({ overlays: [{ ...title, startMs: 3000 }] }))).toContain("t runs past");
  });

  test("an element outliving its shot is refused — only overlays span shots", () => {
    const long = { ...shot("a", 0, 2000), elements: [image("a-img", "img", 2500)] };
    expect(why(film({ shots: [long, shot("b", 2000, 2000)] }))).toContain("a-img runs past");
  });

  test("two elements with one id are refused, across shots and overlays", () => {
    expect(why(film({ overlays: [{ ...title, id: "a-img" }] }))).toContain("a-img");
  });

  test("an element naming an asset nobody declared is refused", () => {
    expect(why(film({ overlays: [{ ...pip, assetId: "nope" }] }))).toContain("unknown asset nope");
  });
});

describe("transitions", () => {
  test("a crossfade may not eat more than half of the shot it leaves", () => {
    const into = shot("b", 2000, 2000, { transitionIn: { kind: "crossfade", durationMs: 1200 } });
    expect(why(film({ shots: [shot("a", 0, 2000), into] }))).toContain("half");
    const fine = shot("b", 2000, 2000, { transitionIn: { kind: "crossfade", durationMs: 600 } });
    expect(ok(film({ shots: [shot("a", 0, 2000), fine] }))).toBe(true);
  });
});

describe("linked audio", () => {
  test("a video keeping its audio has exactly one source track linked to it", () => {
    const keeps = { ...pip, keepAudio: true };
    expect(why(film({ overlays: [keeps] }))).toContain("pip keeps its audio");
    expect(ok(film({ overlays: [keeps], audio: [sourceFor()] }))).toBe(true);
  });

  test("a linked track that has drifted from its video is refused, so moving one means moving both", () => {
    const keeps = { ...pip, keepAudio: true };
    expect(why(film({ overlays: [keeps], audio: [sourceFor(1200)] }))).toContain("pip-audio");
    expect(why(film({ overlays: [keeps], audio: [sourceFor(1000, 0)] }))).toContain("pip-audio");
  });

  test("a source track linked to nothing is refused", () => {
    expect(why(film({ audio: [sourceFor()] }))).toContain("pip-audio");
  });
});

describe("requirements()", () => {
  const need = (v: unknown) => [...requirements(Timeline.parse(v))].sort();

  test("each thing v1 could not say names what a renderer must support", () => {
    expect(need(film())).toEqual([]);
    expect(need(film({ overlays: [title] }))).toEqual(["elements"]);
    expect(need(film({ overlays: [pip] }))).toEqual(["elements", "video"]);
    expect(need(film({ overlays: [{ id: "b", kind: "block", blockId: "lower-third", startMs: 0, durationMs: 1000, z: 5, frame: full }] })))
      .toEqual(["blocks", "elements"]);
    expect(need(film({ captions: { style: "pop" } }))).toEqual(["captionMotion"]);
    expect(need(film({ audio: [{ id: "n", assetId: "nar", role: "narration", startMs: 0, gainDb: 0, outMs: 900 }] })))
      .toEqual(["audioTrim"]);
  });
});
