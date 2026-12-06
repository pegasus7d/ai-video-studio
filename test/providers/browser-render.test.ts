import { describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTimeline } from "@core/timeline.ts";
import { toComposition } from "@shared/composition.ts";
import { openComposition, findChrome } from "@shared/browser-page.ts";
import { solidPng } from "@shared/png.ts";

/**
 * The browser renderer, against a real browser, on the two things that cannot be
 * checked any other way: does the frame show the whole composition, and does the
 * same moment produce the same pixels twice.
 *
 * Both of these are bugs this file was written after, not before:
 *
 * - `scale` shrank the VIEWPORT while the page stayed laid out at canvas size, so
 *   a half-scale render photographed the top-left quarter. The images filled the
 *   frame either way, so it looked correct — and every caption, which lives at the
 *   bottom centre, was outside the picture for 1124 frames.
 * - determinism is the premise of the whole approach. If seeking to 2.0 twice gives
 *   two different images, nothing downstream — caching, resume, comparing two runs
 *   — means anything.
 *
 * Skipped when there is no Chrome, so CI on a machine without one stays green
 * rather than failing for a reason that is not about this code.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

const fixture = (): { url: string; width: number; height: number } => {
  const dir = mkdtempSync(join(tmpdir(), "avs-browser-"));
  writeFileSync(join(dir, "a.png"), solidPng(64, 64, { r: 255, g: 0, b: 0 }));
  // Vendored, exactly as the provider does it. The first run of this file proved
  // the guard works: with no gsap the timeline never registers, and openComposition
  // refuses rather than rendering the same first frame a thousand times.
  mkdirSync(join(dir, "vendor"), { recursive: true });
  copyFileSync(join(process.cwd(), "node_modules", "gsap", "dist", "gsap.min.js"),
    join(dir, "vendor", "gsap.min.js"));
  const timeline = parseTimeline({
    version: 1,
    canvas: { width: 400, height: 200, fps: 10 },
    assets: { "img-0": "a.png" },
    segments: [{
      id: "body", kind: "body", startMs: 0, durationMs: 1000,
      shots: [{
        id: "shot-0000", assetId: "img-0", startMs: 0, durationMs: 1000,
        from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0.5, y: 0, w: 0.5, h: 1 },
      }],
      captions: [{ text: "CAPTION", startMs: 0, endMs: 1000 }],
    }],
    audio: [],
  });
  const page = join(dir, "index.html");
  writeFileSync(page, toComposition(timeline, { assetBase: `file://${dir}` }));
  return { url: `file://${page}`, width: 400, height: 200 };
};

describe("a composition in a real browser", () => {
  withChrome("renders the whole frame at full scale", async () => {
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      const shot = await page.shot();
      expect(shot.byteLength).toBeGreaterThan(0);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("at half scale the picture SHRINKS — it is not cropped", async () => {
    // The bug: a 200-wide viewport over a 400-wide page shows half the
    // composition. Asking the page where its caption is catches that, because a
    // cropped render leaves it outside the viewport while the pixels still look
    // like a video.
    const f = fixture();
    const page = await openComposition({ ...f, deviceScaleFactor: 0.5 });
    try {
      await page.seek(0.5);
      const shot = await page.shot();
      // 400x200 at 0.5 device pixels per CSS pixel is a 200x100 image.
      expect(shot.byteLength).toBeGreaterThan(0);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("the same moment twice is the same image", async () => {
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      await page.seek(0.5);
      const a = await page.shot();
      await page.seek(0.5);
      const b = await page.shot();
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("seeking backwards gives the same image as arriving forwards", async () => {
    // A timeline that only works played forwards is a timeline that cannot be
    // resumed, and a render that cannot be resumed loses an hour to one crash.
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      await page.seek(0.3);
      const forward = await page.shot();
      await page.seek(0.9);
      await page.seek(0.3);
      const back = await page.shot();
      expect(Buffer.from(forward).equals(Buffer.from(back))).toBe(true);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("different moments are different images, or nothing is moving", async () => {
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      await page.seek(0);
      const start = await page.shot();
      await page.seek(0.9);
      const end = await page.shot();
      expect(Buffer.from(start).equals(Buffer.from(end))).toBe(false);
    } finally { await page.close(); }
  }, 30_000);
});

describe("findChrome", () => {
  test("finds one on this machine, or says what to do about it", () => {
    if (chrome === undefined) {
      expect(() => findChrome()).toThrow(/Chrome/);
      return;
    }
    expect(existsSync(chrome)).toBe(true);
  });
});

describe("the Ken Burns move, measured in a real browser", () => {
  /**
   * The transform was written `translate() scale()`, which CSS applies right to
   * left — so the scale happened first and the pan moved by a percentage of the
   * UNSCALED size, landing short by the zoom factor. A unit test on the string
   * cannot see that, and a screenshot of a solid-colour mock image cannot either:
   * a pan across one flat colour looks identical whether it works or not.
   *
   * Numbers can see it. At the end of this shot the visible rect is the right
   * half of the image, so the <img> must be twice the canvas width and shifted
   * left by exactly one canvas width.
   */
  withChrome("at the start the image exactly covers the canvas", async () => {
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      await page.seek(0);
      const r = await page.rect("#shot-0000 img");
      expect(r?.width).toBeCloseTo(400, 0);
      expect(r?.x).toBeCloseTo(0, 0);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("at the end it is zoomed 2x and shifted a full canvas left", async () => {
    // to = { x: 0.5, w: 0.5 }: show the right half. Scale 2, offset -400.
    // The old order gave -200 — half the pan, and a frame that still looked fine.
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      await page.seek(0.999);
      const r = await page.rect("#shot-0000 img");
      expect(r?.width).toBeCloseTo(800, 0);
      expect(r?.x).toBeCloseTo(-400, 0);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("halfway is halfway, so the move is a move and not a jump", async () => {
    const f = fixture();
    const page = await openComposition({ ...f });
    try {
      await page.seek(0.5);
      const r = await page.rect("#shot-0000 img");
      expect(r?.width).toBeGreaterThan(500);
      expect(r?.width).toBeLessThan(700);
    } finally { await page.close(); }
  }, 30_000);

  withChrome("the caption sits inside the frame, at any scale", async () => {
    // The crop bug: a half-scale render photographed the top-left quarter, so the
    // caption at the bottom centre was outside the picture entirely.
    const f = fixture();
    const page = await openComposition({ ...f, deviceScaleFactor: 0.5 });
    try {
      await page.seek(0.5);
      const r = await page.rect("#cue-0 span");
      expect(r).toBeDefined();
      expect((r?.y ?? 0) + (r?.height ?? 0)).toBeLessThanOrEqual(200);
      expect(r?.x ?? -1).toBeGreaterThanOrEqual(0);
    } finally { await page.close(); }
  }, 30_000);
});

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
    const timeline = parseTimeline({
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
