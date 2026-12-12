import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTimeline } from "@core/timeline.ts";
import { findChrome } from "@shared/browser-page.ts";
import { checkPixels } from "@shared/pixel-check/check.ts";
import { pixelFindings, type PixelSample, type TextUnit } from "@shared/pixel-check/findings.ts";

/**
 * Seeing the film: an audit that runs inside the page the renderer opens, on what is
 * drawn rather than on what the Timeline says. A fault seen at one sample is `info`
 * (a tween mid-flight, a word arriving); one held across samples gates.
 *
 * The browser half skips without Chrome; the persistence rule is pure and always runs.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

const timeline = parseTimeline({
  version: 1,
  canvas: { width: 640, height: 360, fps: 30 },
  assets: { a: "a.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 2000,
    shots: [{ id: "shot-0000", assetId: "a", startMs: 0, durationMs: 2000,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.9, h: 0.9 } }],
    captions: [{ text: "a caption", startMs: 100, endMs: 1900 }],
  }],
  audio: [],
});

describe("the pixel check in a real page", () => {
  withChrome("a caption 40 px wider than the canvas yields text_clipped with its box and time", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pixel-"));
    const { findings } = await checkPixels(timeline, {
      dir,
      // transform: none — the default pop preset scales the spoken word 110 %, which would widen the box.
      patch: (html) => html.replace("</style>",
        "#cue-0 span { left: 0 !important; } #cue-0-w0 { width: 680px !important; left: -20px !important; transform: none !important; }</style>"),
    });
    const f = findings.find((x) => x.rule === "text_clipped");
    expect(f).toBeDefined();
    expect(f?.level).not.toBe("info");
    expect(f?.box?.width).toBe(680);
    expect(f?.box?.x).toBe(-20);
    expect(f?.atMs).toBeGreaterThanOrEqual(100);
    expect(f?.atMs).toBeLessThan(1900);
  }, 30_000);
});

const unit = (box: TextUnit["box"]): TextUnit => ({
  id: "cue-0 span", text: "a caption", box, clip: { x: 0, y: 0, width: 640, height: 360 },
  fontPx: 30, bold: true, colors: ["rgb(255, 255, 255)"], bg: { r: 0, g: 0, b: 0 },
});
const sample = (atMs: number, box: TextUnit["box"]): PixelSample =>
  ({ atMs, drawn: true, units: [unit(box)] });

describe("persistence", () => {
  test("the same fault for one sample only is info", () => {
    const wide = { x: -20, y: 300, width: 680, height: 40 };
    const fits = { x: 100, y: 300, width: 440, height: 40 };
    const once = pixelFindings([sample(500, wide), sample(1000, fits), sample(1500, fits)],
      { width: 640, height: 360 });
    expect(once.find((f) => f.rule === "text_clipped")?.level).toBe("info");

    const held = pixelFindings([sample(500, wide), sample(1000, wide), sample(1500, fits)],
      { width: 640, height: 360 });
    expect(held.find((f) => f.rule === "text_clipped")?.level).toBe("P0");
  });
});

describe("contrast", () => {
  test("a line is judged by its least legible colour, not by the lit word", () => {
    const u: TextUnit = { ...unit({ x: 100, y: 300, width: 440, height: 40 }),
      colors: ["rgb(255, 255, 255)", "rgba(255, 255, 255, 0.55)"], bg: { r: 128, g: 128, b: 128 } };
    const f = pixelFindings([{ atMs: 0, drawn: true, units: [u] }, { atMs: 500, drawn: true, units: [u] }],
      { width: 640, height: 360 }).find((x) => x.rule === "low_contrast");
    expect(f?.level).toBe("P1");
    expect(f?.message).toContain("#000000");
  });

  test("an outlined line is read against its outline; a hairline outline does not count", () => {
    const at = (outline?: TextUnit["outline"]) => {
      const u: TextUnit = { ...unit({ x: 100, y: 300, width: 440, height: 40 }), fontPx: 40, bg: { r: 255, g: 255, b: 255 },
        ...(outline === undefined ? {} : { outline }) };
      return pixelFindings([{ atMs: 0, drawn: true, units: [u] }, { atMs: 500, drawn: true, units: [u] }],
        { width: 640, height: 360 }).find((x) => x.rule === "low_contrast");
    };
    expect(at()).toBeDefined();
    expect(at({ color: "rgb(0, 0, 0)", px: 4.8 })).toBeUndefined();
    expect(at({ color: "rgb(0, 0, 0)", px: 1 })).toBeDefined();
  });
});
