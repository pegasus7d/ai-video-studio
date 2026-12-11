import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV1 } from "@core/timeline.ts";
import { toComposition } from "@shared/composition.ts";
import { openComposition, findChrome } from "@shared/browser-page.ts";
import { solidPng } from "@shared/png.ts";

/**
 * The seam between two shots, in a real browser.
 *
 * Split from browser-render.test.ts at the 200-line budget: that file is about
 * whether a frame is the frame it claims to be, this one about what happens
 * between two of them.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

describe("the transition between two shots", () => {
  /**
   * "The ground never cuts" — HyperFrames' phrase for the blur swap, and the
   * one thing a browser renderer buys that ffmpeg cannot.
   *
   * Measured in opacity, not pixels, and that is not a shortcut: the mock image
   * provider emits one flat red for every beat, so a crossfade between two mock
   * images is invisible by construction. A test that looked at pixels would
   * have passed whether or not the transition existed.
   */
  const twoShots = (): { url: string; width: number; height: number } => {
    const dir = mkdtempSync(join(tmpdir(), "avs-swap-"));
    writeFileSync(join(dir, "a.png"), solidPng(32, 32, { r: 255, g: 0, b: 0 }));
    writeFileSync(join(dir, "b.png"), solidPng(32, 32, { r: 0, g: 0, b: 255 }));
    mkdirSync(join(dir, "vendor"), { recursive: true });
    copyFileSync(join(process.cwd(), "node_modules", "gsap", "dist", "gsap.min.js"),
      join(dir, "vendor", "gsap.min.js"));
    const timeline = TimelineV1.parse({
      version: 1,
      canvas: { width: 320, height: 180, fps: 30 },
      assets: { "img-0": "a.png", "img-1": "b.png" },
      segments: [{
        id: "body", kind: "body", startMs: 0, durationMs: 4000,
        shots: [
          { id: "shot-0000", assetId: "img-0", startMs: 0, durationMs: 2000,
            from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } },
          { id: "shot-0001", assetId: "img-1", startMs: 2000, durationMs: 2000,
            from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 1, h: 1 } },
        ],
        captions: [],
      }],
      audio: [],
    });
    const page = join(dir, "index.html");
    writeFileSync(page, toComposition(timeline, { assetBase: `file://${dir}` }));
    return { url: `file://${page}`, width: 320, height: 180 };
  };

  withChrome("both shots are on screen at the seam", async () => {
    const page = await openComposition({ ...twoShots() });
    try {
      // The swap runs from 1.87 to 2.0 in, 1.82 to 2.0 out. Mid-swap both are
      // partly visible; at a hard cut exactly one would be.
      await page.seek(1.94);
      const leaving = Number(await page.style("#shot-0000 img", "opacity"));
      const arriving = Number(await page.style("#shot-0001 img", "opacity"));
      expect(leaving).toBeGreaterThan(0);
      expect(leaving).toBeLessThan(1);
      expect(arriving).toBeGreaterThan(0);
      expect(arriving).toBeLessThan(1);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("the arriving shot is blurred on its way in and sharp once there", async () => {
    const page = await openComposition({ ...twoShots() });
    try {
      await page.seek(1.90);
      const during = await page.style("#shot-0001 img", "filter");
      await page.seek(2.3);
      const after = await page.style("#shot-0001 img", "filter");
      expect(during).toContain("blur");
      expect(during).not.toBe(after);
      expect(after === "none" || after?.includes("blur(0")).toBe(true);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("well before the seam only the first shot is visible", async () => {
    const page = await openComposition({ ...twoShots() });
    try {
      await page.seek(1.0);
      expect(Number(await page.style("#shot-0000 img", "opacity"))).toBe(1);
      expect(Number(await page.style("#shot-0001 img", "opacity"))).toBe(0);
    } finally { await page.close(); }
  }, 30_000);
});
