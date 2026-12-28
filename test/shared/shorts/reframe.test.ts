import { describe, expect, test } from "bun:test";
import { pictureArgs, soundArgs, stretches } from "@shared/shorts/cut-args.ts";
import { piecesOf, windowByHand, windowFor } from "@shared/shorts/reframe.ts";

const SRC = { width: 1920, height: 1080 };
const face = (x: number, w = 400) => ({ x, w });
const look = (faces: Array<{ x: number; w: number }>, people: Array<{ x: number; w: number }> = []) => ({ faces, people });

describe("the upright window", () => {
  test("one face: a full frame on it, still when it is still", () => {
    expect(windowFor([look([face(960)]), look([face(980)]), look([face(955)])], SRC)).toEqual({ width: 608, x0: 960, x1: 960, by: "faces" });
  });
  test("a face that walks is followed", () => {
    const w = windowFor([look([face(500, 200)]), look([face(800, 200)]), look([face(1200, 200)])], SRC);
    expect([w.width, w.x0, w.x1]).toEqual([608, 500, 1200]);
  });
  test("a face at the edge never leaves the window outside the picture", () => {
    expect(windowFor([look([face(100, 200)])], SRC).x0).toBe(304);
    expect(windowFor([look([face(1900, 200)])], SRC).x0).toBe(1616);
  });
  test("two close together fit; two far apart get a wider window that holds both", () => {
    expect(windowFor([look([face(850, 250), face(1100, 250)])], SRC).width).toBe(608);
    const far = windowFor([look([face(450, 260), face(1536, 200)])], SRC);
    expect(far.x0 - far.width / 2).toBeLessThanOrEqual(320);
    expect(far.x0 + far.width / 2).toBeGreaterThanOrEqual(1636);
  });
  test("somebody seen from behind counts; a small face far off does not", () => {
    expect(windowFor([look([face(500, 150)], [{ x: 1460, w: 490 }])], SRC).width).toBeGreaterThan(1200);
    expect(windowFor([look([face(500, 400), face(1700, 60)])], SRC)).toEqual({ width: 608, x0: 500, x1: 500, by: "faces" });
  });
  test("one who leaves does not drag the window: it stands still over both places", () => {
    const w = windowFor([look([face(400, 200), face(1400, 200)]), look([face(400, 200)])], SRC);
    expect(w.x0).toBe(w.x1);
    expect(w.width).toBeGreaterThan(1100);
  });
  test("nobody found: a square around the busiest place", () => { expect(windowFor([look([])], SRC, 1800)).toEqual({ width: 1080, x0: 1380, x1: 1380, by: "focus" }); });
  test("by hand, inside the picture", () => { expect(windowByHand({ x: 50, width: 100 }, SRC)).toEqual({ width: 608, x0: 304, x1: 304, by: "hand" }); });
});

describe("the pieces", () => {
  test("cut where the film cuts, with no slivers and nothing lost", () => {
    const p = piecesOf([{ from: 1, to: 3 }, { from: 10, to: 11 }], [31, 50, 52, 88, 315], 30);
    expect(p).toEqual([{ from: 30, to: 50 }, { from: 50, to: 90 }, { from: 300, to: 315 }, { from: 315, to: 330 }]);
    expect(stretches(p)).toEqual([{ from: 30, to: 90 }, { from: 300, to: 330 }]);
  });
  test("sound is cut once a jump; a narrow window has no blur and a wide one has", () => {
    const pieces = piecesOf([{ from: 1, to: 3 }], [60], 30);
    expect(soundArgs("f.mp4", pieces, "o.wav").filter((a) => a === "-i")).toHaveLength(1);
    const args = pictureArgs({ film: "f.mp4", src: SRC, top: "t.png", end: "e.png", wav: "w.wav", to: "o.mp4", pieces: pieces.map((p, i) => ({ ...p, window: { width: i === 0 ? 608 : 1080, x0: 960, x1: 960, by: "faces" as const } })) });
    const graph = args[args.indexOf("-filter_complex") + 1]!;
    expect(graph.match(/boxblur/gu)).toHaveLength(1);
    expect(args[args.lastIndexOf("-t") + 1]).toBe("2.00000");
  });
});
