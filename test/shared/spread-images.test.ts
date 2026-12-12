import { describe, expect, test } from "bun:test";
import { orderBySimilarity, spreadImages } from "@shared/spread-images.ts";

/**
 * The person's images, across the film's beats. Every image is used, none is
 * dropped for scoring low, and nothing is generated unless asked for.
 */
const imgs = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const used = (plan: string[][]): string[] => [...new Set(plan.flat())].sort();

describe("spreadImages", () => {
  test("5 images over 10 beats: each held for two beats, in order, none generated", () => {
    expect(spreadImages(imgs(5), 10)).toEqual([
      ["p0"], ["p0"], ["p1"], ["p1"], ["p2"], ["p2"], ["p3"], ["p3"], ["p4"], ["p4"],
    ]);
  });

  test("uneven: 3 images over 7 beats uses all three, earlier ones held longer", () => {
    const plan = spreadImages(imgs(3), 7);
    expect(plan.map((b) => b.join())).toEqual(["p0", "p0", "p0", "p1", "p1", "p2", "p2"]);
  });

  test("more images than beats: several per beat, every one used, order kept", () => {
    const plan = spreadImages(imgs(7), 3);
    expect(plan).toEqual([["p0", "p1", "p2"], ["p3", "p4"], ["p5", "p6"]]);
  });

  test("equal: one each", () => {
    expect(spreadImages(imgs(4), 4)).toEqual([["p0"], ["p1"], ["p2"], ["p3"]]);
  });

  test("asked for extra images: those beats are empty (generate), photos spread over the rest", () => {
    const plan = spreadImages(imgs(3), 6, 3);
    expect(plan.filter((b) => b.length === 0)).toHaveLength(3);
    expect(used(plan)).toEqual(["p0", "p1", "p2"]);
    expect(plan[0]).toEqual(["p0"]); // the film opens on the person's own picture
  });

  test("never generates more beats than there are", () => {
    const plan = spreadImages(imgs(2), 3, 9);
    expect(used(plan)).toEqual(["p0", "p1"]);
    expect(plan).toHaveLength(3);
  });

  test("no images: every beat generates", () => {
    expect(spreadImages([], 3)).toEqual([[], [], []]);
  });
});

describe("orderBySimilarity", () => {
  // Beats talk about launch, then staging, then orbit; files arrived in another order.
  const beats = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const images = [
    { path: "orbit.png", vector: [0, 0, 1] },
    { path: "launch.png", vector: [1, 0, 0] },
    { path: "staging.png", vector: [0, 1, 0] },
  ];
  const dot = (a: number[], b: number[]): number => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);

  test("orders images by where in the story they fit best", () => {
    expect(orderBySimilarity(images, beats, dot)).toEqual(["launch.png", "staging.png", "orbit.png"]);
  });

  test("rejects nothing, however low the score", () => {
    const weak = [...images, { path: "unrelated.png", vector: [0, 0, 0] }];
    expect(orderBySimilarity(weak, beats, dot)).toHaveLength(4);
  });
});
