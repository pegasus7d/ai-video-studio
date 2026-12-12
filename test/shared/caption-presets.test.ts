import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetAss } from "@shared/ass-presets.ts";
import { BrandKit, FONTS_DIR, fontFile, loadBrand } from "@shared/brand.ts";
import { joinFragments } from "@shared/composition/caption-lines.ts";
import { captionPx, captionZone } from "@shared/composition/caption-zone.ts";
import { presetHtml } from "@shared/composition/caption-preset-html.ts";
import { CAPTION_PRESETS, placeCaptions, PRESET } from "@shared/composition/caption-presets.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { readFontMetrics, textWidth } from "@shared/font-metrics.ts";

/**
 * Owner feedback on run_mxkhpf9a (9:16, ffmpeg/kenburns): the spoken word's box was a flat,
 * washed-out SQUARE, low, overrunning the word, and neighbours were cut ("The ‘ocket",
 * "-s—and"). These are that demo's own words, as Whisper timed them into cues.
 */
const DEMO = "The rocket ignites, surging upward at 160 km -h within seconds. As it ascends, it sheds outer stages, each burning out and separating to reduce weight, maximizing efficiency. Once in the thinner atmosphere above 100 km, the engines keep firing. The rocket reaches orbital speed—about 7 .8 km -s—and follows a precise path to match the desired orbit. Then, it deploys its satellite or payload into place."
  .split(" ").map((text, i) => ({ text, startMs: 300 + i * 320, endMs: 300 + i * 320 + 280 }));
const kit = loadBrand();
const TALL = { width: 1080, height: 1920 };
const WIDE = { width: 1920, height: 1080 };
const ff = await resolveFfmpeg().catch(() => undefined);
const poppins = readFontMetrics(join(FONTS_DIR, "poppins-latin-800-normal.woff2"));

describe("font metrics, read from the vendored woff2", () => {
  test("advances and vertical metrics equal FreeType's for Poppins 800", () => {
    // FreeType (Pillow 13, size 1000): H 743, r 447, "The rocket" 5471, — 933, space 191.
    expect(textWidth(poppins, "H")).toBeCloseTo(0.743, 6);
    expect(textWidth(poppins, "The rocket")).toBeCloseTo(5.471, 6);
    expect(textWidth(poppins, "—")).toBeCloseTo(0.933, 6);
    expect(poppins.advance(" ")).toBeCloseTo(0.191, 6);
    expect([poppins.ascent, poppins.descent]).toEqual([1.05, 0.35]);
    expect(poppins.winAscent + poppins.winDescent).toBeCloseTo(1.762, 6);
    expect(poppins.capHeight).toBeGreaterThan(0.6);
  });

  test("the real ascender and descender lines, from the glyph outlines, equal FreeType's", () => {
    // FreeType bbox (Pillow 13, size 1000, anchor ls): "bdfhklt" top, "gjpqy" bottom.
    expect(poppins.ascender).toBeCloseTo(0.789, 6);
    expect(poppins.descender).toBeCloseTo(0.276, 6);
    const inter = readFontMetrics(join(FONTS_DIR, "inter-latin-700-normal.woff2"));
    // Inter is 2048 units an em; FreeType's figure is rounded to a thousandth.
    expect(inter.ascender).toBeCloseTo(0.762, 3);
    expect(inter.descender).toBeCloseTo(0.216, 3);
  });
});

describe("never clip a word", () => {
  test("a cue that starts mid-word joins the word before it, punctuation and all", () => {
    const words = joinFragments(DEMO).map((w) => w.text);
    expect(words).toContain("7.8");
    expect(words).toContain("km-s—and");
    expect(words).toContain("km-h");
    for (const w of words) expect(w).not.toMatch(/^[.,;:!?\-—–)%]/u);
    expect(words.join("")).toBe(DEMO.map((w) => w.text).join(""));
  });

  for (const canvas of [TALL, WIDE]) {
    for (const preset of CAPTION_PRESETS) {
      test(`${preset} ${canvas.width}x${canvas.height}: every word whole, inside the column, no box over a neighbour`, () => {
        const zone = captionZone(canvas, "bottom", []);
        const placed = placeCaptions(DEMO, canvas, zone, kit, preset);
        expect(placed.groups.flatMap((g) => g.words.map((w) => w.text)).join("")).toBe(DEMO.map((w) => w.text).join(""));
        for (const g of placed.groups) {
          expect(g.words.length).toBeLessThanOrEqual(4);
          // Only the spoken word grows (pop) or carries a pill, so each edge is checked against a still neighbour.
          const grow = (w: { width: number }) => (preset === "pop" ? ((PRESET.popScale - 1) / 2) * w.width : 0);
          const pad = preset === "pill" ? PRESET.padX * g.size : 0;
          for (const [j, w] of g.words.entries()) {
            expect(w.x - pad - grow(w)).toBeGreaterThanOrEqual(zone.x - 0.5);
            expect(w.x + w.width + pad + grow(w)).toBeLessThanOrEqual(zone.x + zone.width + 0.5);
            const next = g.words[j + 1];
            if (next !== undefined && next.baseline === w.baseline) {
              expect(w.x + w.width + pad + grow(w)).toBeLessThanOrEqual(next.x);
              expect(w.x + w.width).toBeLessThanOrEqual(next.x - pad - grow(next));
            }
          }
        }
      });
    }
  }
});

describe("the three presets", () => {
  test("Shorts-sized: 5.5 % of a 9:16 frame's height, 4 % of a 16:9's", () => {
    expect(captionPx(TALL)).toBe(106);
    expect(captionPx(WIDE)).toBe(43);
  });

  test("pill: rounded, ascender to descender plus padding, as wide as the word's real glyphs", () => {
    const placed = placeCaptions(DEMO, TALL, captionZone(TALL, "bottom", []), kit, "pill");
    const g = placed.groups[0]!;
    const [w, pill] = [g.words[1]!, g.pills[1]!];
    expect(w.width).toBeCloseTo(textWidth(poppins, "rocket") * g.size, 6);
    expect(pill.w).toBeCloseTo(w.width + 2 * PRESET.padX * g.size, 6);
    // Ascender line to descender line, 0.12 em clear above and below: p, y, g inside, caps not cramped.
    expect(PRESET.padY).toBe(0.12);
    expect(pill.y).toBeCloseTo(w.baseline - (poppins.ascender + PRESET.padY) * g.size, 6);
    expect(pill.y + pill.h).toBeCloseTo(w.baseline + (poppins.descender + PRESET.padY) * g.size, 6);
    expect(pill.r).toBeCloseTo(PRESET.radius * pill.h, 6);
  });

  for (const canvas of [TALL, WIDE]) {
    test(`pill ${canvas.width}x${canvas.height}: a tall pill covers no other row's letters and stays in the zone`, () => {
      const zone = captionZone(canvas, "bottom", []);
      for (const g of placeCaptions(DEMO, canvas, zone, kit, "pill").groups) {
        for (const [j, p] of g.pills.entries()) {
          expect(p.y + p.h).toBeLessThanOrEqual(zone.y + zone.height + 0.5);
          for (const o of g.words.filter((x) => x.baseline !== g.words[j]!.baseline)) {
            const [top, bottom] = [o.baseline - poppins.ascender * g.size, o.baseline + poppins.descender * g.size];
            expect(p.y + p.h <= top || p.y >= bottom).toBe(true);
          }
        }
      }
    });
  }

  test("plate: one rounded plate per group, around every word of it", () => {
    const placed = placeCaptions(DEMO, TALL, captionZone(TALL, "bottom", []), kit, "plate");
    for (const g of placed.groups) {
      const p = g.plate!;
      for (const w of g.words) {
        expect(w.x).toBeGreaterThan(p.x);
        expect(w.x + w.width).toBeLessThan(p.x + p.w);
        expect(w.baseline).toBeLessThan(p.y + p.h);
      }
    }
  });

  test("the kit's highlight is a vivid purple: white reads on it, it reads on white", () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(kit.colours.highlight.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    const sat = (max - min) / (1 - Math.abs(2 * l - 1));
    const hue = 60 * ((r - g) / (max - min) + 4);
    expect(max).toBe(b);
    expect(hue).toBeGreaterThan(255);
    expect(hue).toBeLessThan(280);
    expect(sat).toBeGreaterThan(0.7);
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    expect(1.05 / (lum + 0.05)).toBeGreaterThanOrEqual(4.5);
    expect(kit.captions.style).toBe("pill");
    for (const style of CAPTION_PRESETS) expect(BrandKit.parse({ ...kit, captions: { style } }).captions.style).toBe(style);
  });
});

describe("browser and libass draw the same thing in the same place", () => {
  for (const preset of CAPTION_PRESETS) {
    test(`${preset}: every word's left and baseline, and every pill and plate, agree`, () => {
      const zone = captionZone(TALL, "bottom", []);
      const placed = placeCaptions(DEMO, TALL, zone, kit, preset);
      const ass = presetAss(DEMO, TALL, kit, preset);
      const html = presetHtml(placed, kit, preset).cues;
      expect(ass).not.toMatch(/^Style: [^\n]*,3,/mu);
      const m = placed.metrics;
      for (const [i, g] of placed.groups.entries()) {
        // Everything in the page is placed inside the group's span; add its offset back.
        const span = new RegExp(`id="cue-${i}"[^>]*><span style="left:([\\d.-]+)px;top:([\\d.-]+)px`, "u").exec(html);
        expect(span).not.toBeNull();
        const [ox, oy] = [Number(span![1]), Number(span![2])];
        for (const [j, w] of g.words.entries()) {
          const b = new RegExp(`id="cue-${i}-w${j}"[^>]*style="left:([\\d.-]+)px;top:([\\d.-]+)px`, "u").exec(html);
          expect(b).not.toBeNull();
          expect(ox + Number(b![1])).toBeCloseTo(w.x, 0);
          expect(oy + Number(b![2]) + m.ascent * g.size).toBeCloseTo(w.baseline, 0);
          const at = `\\an7\\pos(${w.x.toFixed(1)},${(w.baseline - m.winAscent * g.size).toFixed(1)})`;
          // pop's lit word is placed by its centre, which it grows about; the others by their top left.
          const centre = `\\an5\\pos(${(w.x + w.width / 2).toFixed(1)},${(w.baseline + (m.winDescent - m.winAscent) / 2 * g.size).toFixed(1)})`;
          expect(ass.includes(at) || (preset === "pop" && ass.includes(centre))).toBe(true);
        }
        for (const [j, p] of g.pills.entries()) {
          const b = new RegExp(`id="cue-${i}-p${j}" class="pill" style="left:([\\d.-]+)px;top:([\\d.-]+)px;width:([\\d.]+)px;height:([\\d.]+)px;border-radius:([\\d.]+)px`, "u").exec(html);
          const got = [ox + Number(b![1]), oy + Number(b![2]), Number(b![3]), Number(b![4]), Number(b![5])];
          for (const [k, v] of [p.x, p.y, p.w, p.h, p.r].entries()) expect(Math.abs((got[k] ?? 0) - v)).toBeLessThan(0.15);
          expect(ass).toContain(`\\an7\\pos(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
        }
        if (g.plate !== undefined) {
          const p = g.plate;
          expect(html).toContain(`<span style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;width:${p.w.toFixed(1)}px;height:${p.h.toFixed(1)}px;border-radius:${p.r.toFixed(1)}px`);
          expect(ass).toContain(`\\an7\\pos(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
        }
      }
      if (preset !== "pop") expect(ass).toMatch(/\\p1\}m [\d.]+ 0 l [\d.]+ 0 b /u);
    });
  }

  const withLibass = ff?.hasLibass === true ? test : test.skip;
  withLibass("libass burns the pill where the layout put it, in the kit's face", () => {
    const canvas = { width: 540, height: 960 };
    const dir = mkdtempSync(join(tmpdir(), "preset-ass-"));
    writeFileSync(join(dir, "c.ass"), presetAss(DEMO, canvas, kit, "pill"));
    // 0.75 s: "rocket", the second word, is being said.
    const res = Bun.spawnSync([ff?.path ?? "ffmpeg", "-v", "error", "-f", "lavfi", "-i", `color=c=0x808080:s=${canvas.width}x${canvas.height}:d=1`,
      "-vf", `subtitles=filename=${join(dir, "c.ass")}:fontsdir=${FONTS_DIR}`, "-ss", "0.75", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
    const px = res.stdout;
    const hi = [1, 3, 5].map((i) => parseInt(kit.colours.highlight.slice(i, i + 2), 16));
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        const o = (y * canvas.width + x) * 3;
        if (hi.every((c, k) => Math.abs((px[o + k] ?? 0) - c) < 12)) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      }
    }
    const g = placeCaptions(DEMO, canvas, captionZone(canvas, "bottom", []), kit, "pill").groups[0]!;
    const [pill, word] = [g.pills[1]!, g.words[1]!];
    expect(Math.abs(x0 - pill.x)).toBeLessThanOrEqual(2);
    expect(Math.abs(x1 + 1 - (pill.x + pill.w))).toBeLessThanOrEqual(2);
    expect(Math.abs(y0 - pill.y)).toBeLessThanOrEqual(2);
    expect(Math.abs(y1 + 1 - (pill.y + pill.h))).toBeLessThanOrEqual(2);
    // The white glyphs of "rocket": padded inside the pill, as wide as Poppins 800 says (a fallback face is not).
    let [i0, i1] = [Infinity, -1];
    for (let y = Math.ceil(pill.y); y < pill.y + pill.h; y++) {
      for (let x = Math.ceil(pill.x); x < pill.x + pill.w; x++) {
        const o = (y * canvas.width + x) * 3;
        if ((px[o] ?? 0) > 235 && (px[o + 1] ?? 0) > 235 && (px[o + 2] ?? 0) > 235) [i0, i1] = [Math.min(i0, x), Math.max(i1, x)];
      }
    }
    expect(i0 - pill.x).toBeGreaterThan(0.6 * PRESET.padX * g.size);
    expect(pill.x + pill.w - i1).toBeGreaterThan(0.6 * PRESET.padX * g.size);
    expect(Math.abs(i1 + 1 - i0 - word.width)).toBeLessThan(0.08 * word.width);
    expect(fontFile(kit.fonts.caption)).toBe("poppins-latin-800-normal.woff2");
  });
});
