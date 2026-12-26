import { describe, expect, test } from "bun:test";
import stage from "@stages/motion/stage.ts";

/**
 * The ambient-motion check (ADR 0030 addendum): before a picture is animated, ask whether
 * anything in it moves on its own. One unit per picture the animate level would animate;
 * a picture a shot is explicitly marked to animate is never asked — the mark wins.
 */
describe("motion stage", () => {
  test("declares its kind and upstream", () => {
    expect(stage.kind).toBe("motion");
    expect(stage.upstream).toEqual(["beats", "image"]);
  });

  const style = "moody film look";
  const beats = [0, 1, 2, 3].map((index) => ({ index, text: `beat ${index}`, imagePrompt: `a harbour ${index} as it sinks. ${style}`, style }));
  // Pictures: a, a, b, c — beats 0 and 1 hold the same picture.
  const source = ["a", "a", "b", "c"];
  const upstream = [
    { stage: "beats", unitId: "beats-0000", out: { beats } },
    ...[0, 1, 2, 3].map((i) => ({ stage: "image", unitId: `image-000${i}`, out: { imagePath: `/i/${i}.png`, width: 1280, height: 704, source: source[i] } })),
  ] as never;
  const ctx = (animate: string, shots: Record<string, unknown> = {}) =>
    ({ seed: 10, request: { animate, edits: { shots, captions: {} }, canvas: { width: 1080, height: 1920, fps: 30 } } }) as never;

  test("all: one unit per picture, numbered in film order, described without its look or its event", async () => {
    const units = await stage.plan(upstream, ctx("all"));
    expect(units.map((u) => u.unitId)).toEqual(["motion-0000", "motion-0002", "motion-0003"]);
    expect(units.map((u) => u.input.picture)).toEqual([1, 2, 3]);
    expect(units[0]!.input.description).toBe("a harbour 0");
  });

  test("hero: only the opening picture; off: none", async () => {
    expect((await stage.plan(upstream, ctx("hero"))).map((u) => u.unitId)).toEqual(["motion-0000"]);
    expect(await stage.plan(upstream, ctx("off"))).toEqual([]);
  });

  test("a shot marked to animate is never asked: the mark wins", async () => {
    const units = await stage.plan(upstream, ctx("all", { "shot-0002": { animate: true } }));
    expect(units.map((u) => u.unitId)).toEqual(["motion-0000", "motion-0003"]);
  });

  test("a beat with no description of its own (fallback) is never asked: nothing was written to judge", async () => {
    const withFallback = [
      { stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 3 ? { ...b, fallback: true } : b)) } },
      ...(upstream as unknown as unknown[]).slice(1),
    ] as never;
    expect((await stage.plan(withFallback, ctx("all"))).map((u) => u.unitId)).toEqual(["motion-0000", "motion-0002"]);
  });

  test("a shot with a 3D subject is never asked: Blender moves it (ADR 0033)", async () => {
    const subject = { asset: "bird", action: "fly", camera: "side", placement: "center", scale: 0.5, travel: "none" };
    const generated = [
      { stage: "beats", unitId: "beats-0000", out: { beats: beats.map((b) => (b.index === 3 ? { ...b, subject } : b)) } },
      ...[0, 1, 2, 3].map((i) => ({ stage: "image", unitId: `image-000${i}`, out: { imagePath: `/i/${i}.png`, width: 1280, height: 704 } })),
    ] as never;
    expect((await stage.plan(generated, ctx("all"))).map((u) => u.unitId)).toEqual(["motion-0000", "motion-0001", "motion-0002"]);
  });
});
