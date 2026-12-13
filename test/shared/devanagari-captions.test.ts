import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { presetAss } from "@shared/ass-presets.ts";
import { buildAss, DEFAULT_ASS_STYLE } from "@shared/ass.ts";
import { brandHead, DEVANAGARI, devanagariFile, FONTS_DIR, loadBrand } from "@shared/brand.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { placeCaptions } from "@shared/composition/caption-presets.ts";
import { fontMetrics, textWidth } from "@shared/font-metrics.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { v2Film } from "../fixtures/v2-film.ts";

/**
 * Hindi captions (ADR 0032). The brand's faces are Fontsource LATIN subsets, so a
 * Devanagari word falls back — in Chrome to whatever the system has, in libass to
 * whatever CoreText offers — unless the vendored Noto Sans Devanagari is named.
 * English captions must come out exactly as before.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;
const kit = loadBrand();
const TALL = { width: 1080, height: 1920 };
const cues = ["एक", "चींटी", "पहाड़", "नहीं", "हिला", "सकती।"].map((text, i) => ({ text, startMs: 300 + i * 400, endMs: 600 + i * 400 }));
const noto = fontMetrics(join(FONTS_DIR, devanagariFile(800)));

describe("the vendored face", () => {
  test("three weights and the licence are in compositions/fonts", () => {
    for (const w of [400, 700, 800]) expect(existsSync(join(FONTS_DIR, devanagariFile(w)))).toBe(true);
    expect(existsSync(join(FONTS_DIR, "OFL-NotoSansDevanagari.txt"))).toBe(true);
  });

  test("a weight it does not ship takes the nearest it does", () => {
    expect(devanagariFile(600)).toBe(devanagariFile(700));
    expect(devanagariFile(900)).toBe(devanagariFile(800));
  });
});

describe("layout measures a Hindi word with the face that draws it", () => {
  test("a Devanagari word is as wide as Noto's advances, not as many .notdef boxes", () => {
    const placed = placeCaptions(cues, TALL, captionZone(TALL, "bottom", []), kit, "pop");
    const word = placed.groups.flatMap((g) => g.words.map((w) => ({ w, size: g.size }))).find((x) => x.w.text === "चींटी")!;
    expect(word.w.width / word.size).toBeCloseTo(textWidth(noto, "चींटी"), 3);
  });
});

describe("libass is told the face", () => {
  test("a Devanagari word names Noto Sans Devanagari, sized and placed by Noto's own cell", () => {
    const ass = presetAss(cues, TALL, kit, "pop");
    const placed = placeCaptions(cues, TALL, captionZone(TALL, "bottom", []), kit, "pop");
    const g = placed.groups[0]!;
    const w = g.words[1]!;
    expect(ass).toContain(`\\fn${DEVANAGARI.family}`);
    expect(ass).toContain(`\\an7\\pos(${w.x.toFixed(1)},${(w.baseline - noto.winAscent * g.size).toFixed(1)})\\fs${(g.size * (noto.winAscent + noto.winDescent)).toFixed(2)}`);
  });

  test("an English caption names no extra face — byte-for-byte what it was", () => {
    const en = [{ text: "Ants", startMs: 300, endMs: 700 }, { text: "push.", startMs: 700, endMs: 1100 }];
    expect(presetAss(en, TALL, kit, "pop")).not.toContain("\\fn");
    expect(buildAss(en, DEFAULT_ASS_STYLE)).not.toContain("\\fn");
  });

  test("plain and karaoke captions switch face for the Devanagari run only", () => {
    const ass = buildAss([{ text: "चींटी, ants", startMs: 0, endMs: 900 }], DEFAULT_ASS_STYLE);
    expect(ass).toContain(`{\\fn${DEVANAGARI.family}}चींटी{\\fn},`);
  });
});

describe("the browser falls back to it for Devanagari only", () => {
  test("the page declares the face for the Devanagari range, after the brand's own in every stack", () => {
    const head = brandHead(kit);
    expect(head).toContain(`font-family: "${DEVANAGARI.family}"`);
    expect(head).toContain("unicode-range: U+0900-097F");
    expect(head).toContain(`--brand-caption-font: "${kit.fonts.caption.family}", "${DEVANAGARI.family}", ui-sans-serif`);
    expect(head).not.toMatch(/https?:/u);
  });

  test("a staged page carries the Noto files beside the brand's", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-deva-stage-"));
    await stageComposition(dir, v2Film({}), `file://${dir}`);
    for (const w of [400, 700, 800]) expect(existsSync(join(dir, "vendor", "fonts", devanagariFile(w)))).toBe(true);
  });

  withChrome("a Devanagari caption is drawn in Noto Sans Devanagari — not tofu, not a system face", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-deva-px-"));
    const { page } = await stageComposition(dir, v2Film({}), `file://${dir}`);
    const p = await openComposition({ url: `file://${page}`, width: 320, height: 180 });
    const draw = (family: string) => p.evaluate<boolean>(`(async () => {
      document.body.innerHTML = '<b id="t" style="position:fixed;left:0;top:0;width:320px;height:180px;background:#000;color:#fff;' +
        'font-size:48px;line-height:80px;font-weight:800;font-family:${family.replace(/"/gu, "&quot;")}">चींटी<br>क्षमा</b>';
      await document.fonts.load('800 48px "${DEVANAGARI.family}"', 'चींटी');
      await document.fonts.ready;
      return true;
    })()`);
    // On a canvas the baseline is fixed, so only the face can differ. (In a DOM line box the
    // strut comes from the stack's FIRST face, which moves a Hindi baseline — as it should.)
    const glyphs = (stack: string) => p.evaluate<string>(`(() => {
      const c = document.createElement("canvas"); c.width = 320; c.height = 180;
      const x = c.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, 320, 180);
      x.fillStyle = "#fff"; x.font = '800 48px ' + ${JSON.stringify(stack)}.replace("STACK", getComputedStyle(document.documentElement).getPropertyValue("--brand-caption-font"));
      x.fillText("चींटी", 10, 70); x.fillText("क्षमा", 10, 150);
      return c.toDataURL();
    })()`);
    try {
      await draw("var(--brand-caption-font)");
      const ours = await p.png({ x: 0, y: 0, width: 320, height: 180 });
      await draw(`"${kit.fonts.caption.family}", sans-serif`);
      const system = await p.png({ x: 0, y: 0, width: 320, height: 180 });
      await draw(`"${DEVANAGARI.family}"; color:#000`);
      const blank = await p.png({ x: 0, y: 0, width: 320, height: 180 });
      // The page's caption is drawn, and not in the face the system would have chosen...
      expect(Buffer.from(ours).equals(Buffer.from(system))).toBe(false);
      expect(Buffer.from(ours).equals(Buffer.from(blank))).toBe(false);
      // ...but in exactly the glyphs Noto alone draws, matras and the क्ष conjunct included.
      expect(await glyphs("STACK")).toBe(await glyphs(`"${DEVANAGARI.family}"`));
      expect(await glyphs("STACK")).not.toBe(await glyphs(`"${kit.fonts.caption.family}", sans-serif`));
      // And the face really loaded from the page's own files: real glyphs, not .notdef boxes.
      const loaded = await p.evaluate<string[]>(`[...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "") + " " + f.weight)`);
      expect(loaded).toContain(`${DEVANAGARI.family} 800`);
      const notdef = await p.evaluate<boolean>(`document.fonts.check('800 48px "${DEVANAGARI.family}"', 'चींटी')`);
      expect(notdef).toBe(true);
    } finally { await p.close(); }
  }, 30_000);
});
