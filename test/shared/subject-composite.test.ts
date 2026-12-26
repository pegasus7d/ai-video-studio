import { describe, expect, test } from "bun:test";
import { compositeArgs, compositeFrames, lightOf, loopKey, loopJob, sourceToOutput } from "@shared/subject-composite.ts";

/** A 3D loop over its plate (ADR 0033): what Blender is asked, what is cached, where ffmpeg puts it. */
const base = { assetHash: "a", action: "Fly", camera: "side", light: "day-neutral", frames: 24, size: 1024, scale: 1, yaw: 0, colours: {}, script: "s", blender: "/B" };
const pick = { asset: "bird", action: "fly", camera: "side", placement: "left", scale: 0.5, travel: "none" } as const;
const args = (over: object = {}, o: object = {}) =>
  compositeArgs({ plate: "/p.png", framesDir: "/f", out: "/o.mp4", width: 1080, height: 1920, fps: 30, frames: 24, durationMs: 5000, pick: { ...pick, ...over }, ...o });
const graph = (a: string[]) => a[a.indexOf("-filter_complex") + 1]!;

describe("the cache key", () => {
  test("is stable, and moves with everything that changes a pixel", () => {
    expect(loopKey(base)).toBe(loopKey({ ...base }));
    for (const change of [{ assetHash: "b" }, { action: "Glide" }, { camera: "low" }, { light: "night-cool" }, { frames: 30 }, { size: 512 }, { scale: 2 }, { yaw: 90 }, { colours: { Head: "#ffffff" } }, { script: "t" }, { blender: "/C" }]) {
      expect(loopKey({ ...base, ...change })).not.toBe(loopKey(base));
    }
  });
});

describe("the job Blender reads", () => {
  test("carries only what the scene needs: no plate, no placement, nothing a model wrote", () => {
    const job = loopJob({ ...base, file: "/m/bird.glb", grounded: false, outDir: "/out" });
    expect(job).toEqual({ asset: "/m/bird.glb", action: "Fly", camera: "side", light: "day-neutral", frames: 24, size: 1024, scale: 1, yaw: 0, colours: {}, grounded: false, samples: 16, outDir: "/out" });
  });
});

describe("the light is one of a few, read from the plate", () => {
  const solid = (r: number, g: number, b: number) => new Uint8Array(Array.from({ length: 64 }, () => [r, g, b]).flat());
  test("bright, dark, warm and cool plates", () => {
    expect(lightOf(solid(200, 200, 200))).toBe("day-neutral");
    expect(lightOf(solid(20, 25, 50))).toBe("night-cool");
    expect(lightOf(solid(150, 100, 60))).toBe("dusk-warm");
  });
});

describe("the composite", () => {
  test("a subject that stays put loops whole flaps, so the clip's end meets its start", () => {
    expect(compositeFrames({ frames: 24, fps: 30, durationMs: 5000, travel: "none" })).toBe(96);
    expect(args()).toContain("96");
  });
  test("a subject that travels gets one clip as long as the shot: it crosses once and never jumps back", () => {
    expect(compositeFrames({ frames: 24, fps: 30, durationMs: 5000, travel: "left-to-right" })).toBe(150);
    expect(sourceToOutput(29, 30)).toBe(36); // 24 fps source, 30 fps film: the same 1.2 s
  });
  test("it is sized by the frame's width and faces the way it goes", () => {
    expect(graph(args())).toContain("scale=540:540");
    expect(graph(args({ travel: "left-to-right" }))).not.toContain("hflip");
    expect(graph(args({ travel: "right-to-left" }))).toContain("hflip");
    expect(graph(args({ placement: "right" }))).toContain("hflip"); // still, it looks into the frame
  });
  test("on the ground it neither bobs nor hangs in the sky, wherever it was placed", () => {
    expect(graph(args({ placement: "upper" }))).toContain("sin(");
    const walking = graph(args({ placement: "upper" }, { grounded: true }));
    expect(walking).not.toContain("sin(");
    expect(walking).toBe(graph(args({ placement: "center" }, { grounded: true })));
  });
  test("the plate fills the canvas and the clip is silent", () => {
    expect(graph(args())).toContain("scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920");
    expect(args()).toContain("-an");
  });
});
