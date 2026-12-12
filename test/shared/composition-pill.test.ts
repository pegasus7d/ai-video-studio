import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV1, TimelineV2 } from "@core/timeline.ts";
import { loadBrand } from "@shared/brand.ts";
import { toComposition } from "@shared/composition.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { placeCaptions } from "@shared/composition/caption-presets.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { presenterFrame } from "@stages/compose/presenter.ts";

/**
 * Pill captions (report youtube-look §1.2): groups of two to four words, the word being
 * spoken on a pill of the kit's `highlight`, the rest outlined white; kept inside what
 * YouTube does not cover — a Short's title and channel own its bottom quarter and its
 * buttons the right fifth — and beside a drawn narrator, never across it.
 */
const words = "the river froze solid that winter and nobody crossed it again".split(" ")
  .map((text, i) => ({ text, startMs: 200 + i * 300, endMs: 200 + i * 300 + 260 }));
// The pill preset, with a purple pill: the neutral kit's default is white words, no box, now.
const base = loadBrand();
const kit = { ...base, colours: { ...base.colours, highlight: "#7c3aed" }, captions: { ...base.captions, style: "pill" as const } };
const SHAPES = [[1920, 1080], [1080, 1920]] as const;

const v2 = (w: number, h: number, style = "plain", groupWords = 6) => TimelineV2.parse({
  version: 2, canvas: { width: w, height: h, fps: 30 }, assets: {},
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [{ id: "a", startMs: 0, durationMs: 4000, elements: [
      { id: "bg", kind: "solid", color: "#203040", startMs: 0, durationMs: 4000, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 } }] }],
    // A text overlay makes it a v2 the renderer draws as v2, not as the v1 it would downgrade to.
    overlays: [{ id: "t", kind: "text", text: "Winter", role: "label", startMs: 0, durationMs: 1000, z: 5, frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 } }],
    captions: { cues: words, style, groupWords },
  }],
  audio: [],
});
const v1 = (w: number, h: number) => TimelineV1.parse({
  version: 1, canvas: { width: w, height: h, fps: 30 }, assets: { i: "i.png" },
  segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 4000,
    shots: [{ id: "s0", assetId: "i", startMs: 0, durationMs: 4000, from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } }],
    captions: words }],
  audio: [],
});
const cueWords = (html: string) => [...html.matchAll(/<div id="cue-\d+"[\s\S]*?<\/div>/gu)].map((m) => (m[0].match(/<b /gu) ?? []).length);

describe("pill captions", () => {
  test("a v2 film whose track chose no style takes the kit's pill, in groups of at most four", () => {
    const html = toCompositionV2(v2(1920, 1080, "plain", 6), { assetBase: ".", brand: kit });
    expect(html).toContain("clip cue preset pill");
    expect(Math.max(...cueWords(html))).toBeLessThanOrEqual(4);
    expect(cueWords(html).reduce((a, b) => a + b, 0)).toBe(words.length);
  });

  test("a style the IR chose wins over the kit", () => {
    expect(toCompositionV2(v2(1920, 1080, "karaoke"), { assetBase: ".", brand: kit })).toContain("cue bottom karaoke");
  });

  test("a v1 film takes the kit's pill too, in groups of at most four", () => {
    const html = toComposition(v1(1920, 1080), { assetBase: ".", brand: kit });
    expect(html).toContain("clip cue preset pill");
    expect(Math.max(...cueWords(html))).toBeLessThanOrEqual(4);
  });

  test("16:9 keeps the zone it always had; 9:16 stays above a Short's bottom quarter and left of its buttons", () => {
    const wide = captionZone({ width: 1920, height: 1080 }, "bottom", []);
    expect([wide.x, wide.width, Math.round(wide.y + wide.height)]).toEqual([192, 1536, Math.round(1080 * 0.89)]);
    const tall = captionZone({ width: 1080, height: 1920 }, "bottom", []);
    expect(tall.y + tall.height).toBeLessThanOrEqual(1920 * 0.75);
    expect(tall.x).toBeGreaterThanOrEqual(1080 * 0.06);
    expect(tall.x + tall.width).toBeLessThanOrEqual(1080 * 0.8);
  });

  for (const [w, h] of SHAPES) {
    test(`${w}x${h}: beside the talking presenter, never across it, still inside the safe area`, () => {
      const f = presenterFrame({ width: w, height: h });
      const still = { id: "narrator-still", kind: "image" as const, assetId: "s", fit: "cover" as const, startMs: 0, durationMs: 4000, z: 10, frame: f, motion: [] };
      const z = captionZone({ width: w, height: h }, "bottom", [still]);
      expect(z.x + z.width).toBeLessThanOrEqual(f.x * w);
      expect(z.width).toBeGreaterThanOrEqual(w * 0.4);
      if (h > w) expect(z.y + z.height).toBeLessThanOrEqual(h * 0.75);
    });
  }
});

const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;
const css = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

describe("in the page", () => {
  for (const [w, h] of SHAPES) {
    withChrome(`${w}x${h}: the spoken word, and only it, sits on the highlight, inside the safe area`, async () => {
      const dir = mkdtempSync(join(tmpdir(), "avs-pill-"));
      const { page } = await stageComposition(dir, v2(w, h), `file://${dir}`, undefined, kit);
      const p = await openComposition({ url: `file://${page}`, width: w, height: h });
      try {
        await p.seek(0.65); // words[1] "river" is 500-760
        const lit = async (j: number) => p.style(`#cue-0-p${j}`, "opacity");
        expect(await lit(1)).toBe("1");
        expect(await lit(0)).toBe("0");
        expect(await lit(2)).toBe("0");
        expect(await p.style("#cue-0-p1", "background-color")).toBe(css(kit.colours.highlight));
        const box = (await p.rect("#cue-0 span"))!;
        expect(box.y + box.height).toBeLessThanOrEqual(h * (w > h ? 0.9 : 0.75));
        expect(box.x + box.width).toBeLessThanOrEqual(w * (w > h ? 0.9 : 0.8));
        expect(await p.style("#cue-0-w1", "font-family")).toContain("Poppins");
        // The glyphs Chrome draws are as wide as the layout (and libass) measured them.
        const zone = captionZone({ width: w, height: h }, "bottom", []);
        const laid = placeCaptions(words, { width: w, height: h }, zone, kit, "pill").groups[0]!.words;
        const drawn = await p.evaluate<number[]>(`[...document.querySelectorAll("#cue-0 b")].map((b) => {
          const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect().width; })`);
        expect(drawn.length).toBe(laid.length);
        for (const [j, wd] of laid.entries()) expect(Math.abs((drawn[j] ?? 0) - wd.width)).toBeLessThan(1);
      } finally { await p.close(); }
    }, 30_000);
  }
});
