import { describe, expect, test } from "bun:test";
import { bakeParticles, type Baked, type PathPoint } from "@shared/bake/particles.ts";

/**
 * The particle bake (plan 07 §4.7, S13): a pure, fixed-step function of the followed
 * point, the params and the seed. The page only reads frame n of what it returns.
 */
const FPS = 30;
const P: [number, number] = [0.5, 0.5];
const params = { count: 300, radius: 0.15, front: 0.5, seed: 7 };

/** No hand until `reach`, then held still at P. */
const reachAt = (reach: number, frames: number): PathPoint[] =>
  Array.from({ length: frames }, (_, i) => (i < reach ? undefined : P));

const at = (b: Baked, frame: number, i: number): [number, number] => [b.xy[frame]![2 * i]!, b.xy[frame]![2 * i + 1]!];
const inside = (b: Baked, frame: number, i: number, r: number) => Math.hypot(at(b, frame, i)[0] - P[0], at(b, frame, i)[1] - P[1]) < r;

describe("bakeParticles", () => {
  test("the same seed bakes the same positions; another seed does not", () => {
    const path = reachAt(20, 60);
    const a = bakeParticles(path, params, FPS);
    expect(bakeParticles(path, params, FPS)).toEqual(a);
    expect(bakeParticles(path, { ...params, seed: 8 }, FPS).xy[0]).not.toEqual(a.xy[0]);
    expect(a.xy).toHaveLength(60);
    expect(a.layer).toHaveLength(params.count);
  });

  test("particles within the radius at the reach frame are outside it ten frames later", () => {
    const reach = 20;
    const b = bakeParticles(reachAt(reach, 60), params, FPS);
    const caught = Array.from({ length: params.count }, (_, i) => i).filter((i) => inside(b, reach, i, params.radius));
    expect(caught.length).toBeGreaterThan(5);
    expect(caught.filter((i) => inside(b, reach + 10, i, params.radius))).toEqual([]);
    expect(b.firstPush).toBe(reach);
  });

  test("with no hand the field drifts but nothing is pushed", () => {
    const b = bakeParticles(reachAt(999, 30), params, FPS);
    expect(b.firstPush).toBeUndefined();
    expect(b.xy[29]).not.toEqual(b.xy[0]);
  });

  test("each particle is behind or front from the seed, in the share asked", () => {
    const front = bakeParticles([], { ...params, front: 0.25 }, FPS).layer.filter((l) => l === 1).length;
    expect(front / params.count).toBeGreaterThan(0.18);
    expect(front / params.count).toBeLessThan(0.32);
  });
});
