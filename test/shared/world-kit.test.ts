import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { actFrames, heroShots, loadKit, windowsOf, worldJob } from "@shared/world-kit.ts";

/** Which shots of a film are repainted, how much of the act is drawn, and in what pieces (ADR 0039). */
const kit = loadKit();
const eagle = { subject: { asset: "eagle", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" } as const, setting: "a cliff" };
const lines = ["The eagle watches from its nest.", "Snow falls.", "It soars over the valley.", "It returns to the nest."];

describe("heroShots", () => {
  test("a cast shot whose words name a kit shot becomes it: its own whole picture, no low-poly animal, no empty plate", () => {
    const [a, b, c, d] = heroShots(kit, [eagle, {}, eagle, eagle], lines, 2);
    expect(a!.world).toEqual({ shot: "rest", motion: kit.shots["rest"]!.repaint!.motion });
    expect(a!.picture).toBe(kit.shots["rest"]!.repaint!.picture);
    expect(a).not.toHaveProperty("subject");
    expect(a).not.toHaveProperty("setting");
    expect(b).toEqual({});
    expect(c!.world?.shot).toBe("soar");
    expect(d).toEqual(eagle); // the nest shot is already in the film
  });
  test("the budget is a cap, and 0 changes nothing", () => {
    expect(heroShots(kit, [eagle, {}, eagle, eagle], lines, 1).filter((s) => s.world !== undefined).length).toBe(1);
    expect(heroShots(kit, [eagle, {}, eagle, eagle], lines, 0)).toEqual([eagle, {}, eagle, eagle]);
  });
  test("another animal, or a line no kit shot is about, keeps what it had", () => {
    const wolf = { ...eagle, subject: { ...eagle.subject, asset: "wolf" } };
    expect(heroShots(kit, [wolf], ["The wolf finds a nest."], 2)).toEqual([wolf]);
    expect(heroShots(kit, [eagle], ["The eagle eats a fish."], 2)).toEqual([eagle]);
  });
});

describe("frames", () => {
  test("VACE takes 4n + 1; no more of the act is drawn than the shot plays or the cap allows", () => {
    expect(actFrames(4.21, 60_000, 65)).toBe(65);
    expect(actFrames(4.21, 60_000, 33)).toBe(33);
    expect(actFrames(4.21, 2_500, 65)).toBe(41);
    expect(actFrames(1.4, 60_000, 65)).toBe(21);
  });
  test("windows of 33 share one frame, and cover every frame once otherwise", () => {
    expect(windowsOf(33)).toEqual([{ first: 0, frames: 33 }]);
    expect(windowsOf(65)).toEqual([{ first: 0, frames: 33 }, { first: 32, frames: 33 }]);
    expect(windowsOf(41)).toEqual([{ first: 0, frames: 33 }, { first: 32, frames: 9 }]);
    expect(windowsOf(21)).toEqual([{ first: 0, frames: 21 }]);
  });
});

test("the job keeps the act's own length, so half a shot is the first half of it and not a faster one", () => {
  const job = worldJob(kit, "rest", { width: 384, height: 672, frames: 33 });
  expect(job).toMatchObject({ act: "perched", width: 384, height: 672, fps: 16, frames: 65, depth: true, colour: false });
  expect(job.only).toEqual(Array.from({ length: 33 }, (_, i) => i));
  expect(job.bird.file).toEndWith(".glb");
  expect(job.mood.sky).toContain("_2k.hdr");
  expect(Object.keys(job.scans)).toContain("shrub_04");
});

test("a kit shot offered to films casts an animal the library has", () => {
  const offered = Object.values(kit.shots).flatMap((s) => (s.repaint === undefined ? [] : [s.repaint]));
  expect(offered.length).toBeGreaterThan(0);
  for (const r of offered) expect(kit.assets).toContain(r.asset);
  expect(existsSync("sidecars/vace_window.dgl")).toBe(true);
});

test("a flying bird's head is marked in the depth, and its shot says which way it flies: unmarked, it was painted backwards", () => {
  const script = readFileSync("sidecars/blender_world.py", "utf8");
  expect(script).toContain("self.mark()");
  expect(script).toContain('mark.attribute_name, lift.operation, lift.use_clamp = "mark"');
  for (const s of Object.values(kit.shots).filter((x) => x.subject === "flying" && x.repaint !== undefined)) expect(s.repaint!.motion).toMatch(/from left to right|from right to left/u);
  expect(kit.shots["soar"]!.repaint).toBeDefined();
});
