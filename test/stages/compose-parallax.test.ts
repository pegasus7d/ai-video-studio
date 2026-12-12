import { describe, expect, test } from "bun:test";
import { buildTimeline } from "@stages/compose/build.ts";
import { withParallax } from "@stages/compose/parallax.ts";
import { downgrade, requirements } from "@core/timeline-upgrade.ts";
import { TimelineV2 } from "@core/timeline.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { contractProblems } from "@shared/composition/contract.ts";

/**
 * 2.5D parallax (motion B): a supplied still, split by its depth into a near layer over
 * an inpainted far one, the near layer sliding further than the far. The IR says the
 * offsets; the renderer draws them on the paused timeline, so a frame is a function of
 * its time. A film with no layers is the film it was.
 */
const canvas = { width: 1920, height: 1080, fps: 30 };
const beat = (index: number, ms: number) => ({
  index, text: "t", audioAsset: `nar-${index}`, audioDurationMs: ms, imageAsset: `img-${index}`,
  words: [{ word: "w", startMs: 0, endMs: 400 }],
});
const assets = { "nar-0": "a.wav", "img-0": "a.png", "nar-1": "b.wav", "img-1": "b.png", "img-0-fg": "a.fg.png", "img-0-bg": "a.bg.png" };
const layers = { "img-0": { foreground: "img-0-fg", background: "img-0-bg" } };
const still = (ms = 6000) => buildTimeline({ canvas, assets, beats: [beat(0, ms), beat(1, 5000)] });
const images = (t: ReturnType<typeof withParallax>) =>
  t.version === 2 ? t.segments[0]!.shots.flatMap((s) => s.elements).filter((e) => e.kind === "image") : [];

describe("withParallax", () => {
  test("no layers: the very same film", () => {
    const t = still();
    expect(withParallax(t, undefined)).toBe(t);
    expect(withParallax(t, {})).toBe(t);
  });

  test("a picture with layers draws them, sliding; one without is untouched", () => {
    const t = withParallax(still(), layers);
    const a = images(t).find((e) => e.kind === "image" && e.assetId === "img-0");
    const b = images(t).find((e) => e.kind === "image" && e.assetId === "img-1");
    expect(a?.kind === "image" && a.parallax).toMatchObject({ foreground: "img-0-fg", background: "img-0-bg" });
    expect(a?.kind === "image" && a.parallax !== undefined && Math.abs(a.parallax.to - a.parallax.from)).toBeGreaterThan(0.01);
    expect(b?.kind === "image" && b.parallax).toBeUndefined();
    // The Ken Burns move is kept: parallax is on top of it, not instead of it.
    expect(a?.kind === "image" && a.kenBurns).toBeDefined();
    expect(() => TimelineV2.parse(t)).not.toThrow();
  });

  test("the film says it needs parallax, and ffmpeg cannot be handed it", () => {
    const t = withParallax(still(), layers);
    expect(requirements(t).has("parallax")).toBe(true);
    expect(() => downgrade(t)).toThrow(/parallax/u);
  });

  test("across a split shot the slide is one continuous sweep, never a jump", () => {
    const parts = images(withParallax(still(12_200), layers)).filter((e) => e.kind === "image" && e.assetId === "img-0");
    expect(parts.length).toBeGreaterThan(1);
    const p = parts.map((e) => (e.kind === "image" ? e.parallax! : undefined)!);
    for (let k = 1; k < p.length; k++) expect(p[k]!.from).toBe(p[k - 1]!.to);
    expect(Math.sign(p.at(-1)!.to - p[0]!.from)).not.toBe(0);
  });

  test("deterministic: the same film twice is the same IR and the same page", () => {
    const html = () => toCompositionV2(withParallax(still(), layers) as TimelineV2, { assetBase: "file:///x" });
    expect(withParallax(still(), layers)).toEqual(withParallax(still(), layers));
    expect(html()).toBe(html());
  });

  test("the page draws the far layer under the near one, the near one moving four times as far", () => {
    const html = toCompositionV2(withParallax(still(), layers) as TimelineV2, { assetBase: "file:///x" });
    expect(contractProblems(html)).toEqual([]);
    const far = html.indexOf("a.bg.png"), near = html.indexOf("a.fg.png");
    expect(far).toBeGreaterThan(0);
    expect(near).toBeGreaterThan(far);
    const xs = (cls: string) => [...html.matchAll(new RegExp(`\\.px\\.${cls}", \\{ x: (-?[\\d.]+) \\}, \\{ x: (-?[\\d.]+),`, "gu"))]
      .map((m) => Math.abs(Number(m[2]) - Number(m[1])));
    expect(xs("f")[0]).toBeCloseTo(4 * xs("b")[0]!, 3);
  });
});
