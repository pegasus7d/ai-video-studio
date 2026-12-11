import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { openComposition, findChrome } from "@shared/browser-page.ts";
import { solidPng } from "@shared/png.ts";
import { v2Film } from "../fixtures/v2-film.ts";

/**
 * IR v2 in a real browser (ADR 0017, ADR 0018): what the composition claims, measured
 * in the page. Opacity and boxes rather than pixels, for the reason
 * browser-transition.test.ts gives — and because the screenshots are JPEG.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

const open = async (transition = "crossfade") => {
  const dir = mkdtempSync(join(tmpdir(), "avs-v2-"));
  writeFileSync(join(dir, "a.png"), solidPng(32, 32, { r: 255, g: 0, b: 0 }));
  writeFileSync(join(dir, "b.png"), solidPng(32, 32, { r: 0, g: 0, b: 255 }));
  mkdirSync(join(dir, "vendor"), { recursive: true });
  copyFileSync(join(process.cwd(), "node_modules", "gsap", "dist", "gsap.min.js"), join(dir, "vendor", "gsap.min.js"));
  const page = join(dir, "index.html");
  writeFileSync(page, toCompositionV2(v2Film({ transition }), { assetBase: `file://${dir}` }));
  return openComposition({ url: `file://${page}`, width: 320, height: 180 });
};
const shotBody = (id: string) => `[data-shot="${id}"] > .body`;
const num = async (p: Awaited<ReturnType<typeof open>>, sel: string, prop: string) => Number(await p.style(sel, prop));

describe("browser/hyperframes draws IR v2", () => {
  withChrome("at a crossfade's midpoint the arriving shot is half there, over the leaving one", async () => {
    const page = await open();
    try {
      await page.seek(2.2);
      expect(await num(page, shotBody("b"), "opacity")).toBeCloseTo(0.5, 1);
      expect(await page.style(shotBody("a"), "visibility")).toBe("visible");
      expect(await num(page, shotBody("a"), "opacity")).toBe(1);
      await page.seek(2.5);
      expect(await page.style(shotBody("a"), "visibility")).toBe("hidden");
      expect(await num(page, shotBody("b"), "opacity")).toBe(1);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("a cut is a cut: no overlap at the seam", async () => {
    const page = await open("cut");
    try {
      await page.seek(2.02);
      expect(await page.style(shotBody("a"), "visibility")).toBe("hidden");
      expect(await num(page, shotBody("b"), "opacity")).toBe(1);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("an overlay spanning the seam is on screen either side of it, and gone after", async () => {
    const page = await open();
    try {
      for (const t of [1.9, 2.1]) {
        await page.seek(t);
        expect(await page.style(`[data-el="t"]`, "visibility")).toBe("visible");
      }
      await page.seek(2.6);
      expect(await page.style(`[data-el="t"]`, "visibility")).toBe("hidden");
    } finally { await page.close(); }
  }, 30_000);

  withChrome("an element's frame is where it is drawn: the solid covers the right half", async () => {
    const page = await open();
    try {
      await page.seek(1.0);
      expect(await page.rect(`[data-el="half"]`)).toEqual({ x: 160, y: 0, width: 160, height: 180 });
    } finally { await page.close(); }
  }, 30_000);

  withChrome("a frame is a function of time: twice, and after seeking back, the same bytes", async () => {
    const page = await open();
    try {
      await page.seek(2.2);
      const first = await page.shot();
      await page.seek(0.4);
      await page.seek(2.2);
      expect(Buffer.from(await page.shot()).equals(Buffer.from(first))).toBe(true);
    } finally { await page.close(); }
  }, 30_000);
});
