import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV2 } from "@core/timeline.ts";
import { NARRATOR_FRAME } from "@stages/compose/character.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { checkNarrator } from "@shared/film-check/narrator.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { checkPixels } from "@shared/pixel-check/check.ts";

/**
 * run_mxkait9n, a 1080x1920 character short: at 8 s the burned-in caption ran across
 * the drawn narrator's body. Captions sat centred in 80% of the width; the narrator in
 * the right 28% from 28% down. On every canvas shape the two shared the bottom right.
 */
type Frame = { x: number; y: number; w: number; h: number };
const film = (width: number, height: number, frame: Frame = NARRATOR_FRAME, bg = "#203040") => TimelineV2.parse({
  version: 2,
  canvas: { width, height, fps: 30 },
  assets: {},
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 3000,
    shots: [{ id: "a", startMs: 0, durationMs: 3000, elements: [
      { id: "bg", kind: "solid", color: bg, startMs: 0, durationMs: 3000, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 } }] }],
    overlays: [{ id: "character", kind: "character", characterId: "pip", startMs: 0, durationMs: 3000, z: 10, frame }],
    captions: { cues: [
      { text: "When", startMs: 200, endMs: 500 }, { text: "sunlight", startMs: 500, endMs: 1000 },
      { text: "enters", startMs: 1000, endMs: 1500 }, { text: "atmosphere,", startMs: 1500, endMs: 2800 },
    ] },
  }],
  audio: [],
});

const SHAPES = [[1080, 1920], [1920, 1080], [1080, 1080]] as const;
const px = (f: Frame, w: number, h: number) => ({ x: f.x * w, y: f.y * h, width: f.w * w, height: f.h * h });
const meet = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("captions keep out of the narrator, on every canvas shape", () => {
  for (const [w, h] of SHAPES) {
    test(`${w}x${h}: the caption zone and the narrator do not meet, and the check agrees`, () => {
      const t = film(w, h);
      expect(meet(captionZone(t.canvas, "bottom", t.segments[0]!.overlays), px(NARRATOR_FRAME, w, h))).toBe(false);
      expect(checkNarrator(t)).toEqual([]);
    });
  }

  test("a narrator no column can avoid is flagged, with the overlap measured", () => {
    const f = checkNarrator(film(1080, 1920, { x: 0.1, y: 0.2, w: 0.8, h: 0.8 }));
    expect(f.map((x) => x.rule)).toEqual(["caption_over_narrator"]);
    expect(f[0]!.level).toBe("P1");
    expect(f[0]!.measured["overlapPx2"]).toBeGreaterThan(0);
  });

  test("a film with no narrator keeps the caption zone it always had", () => {
    const z = captionZone({ width: 1920, height: 1080 }, "bottom", []);
    expect(z.x).toBe(192);
    expect(z.width).toBe(1536);
  });
});

const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

describe("in the page the renderer draws", () => {
  withChrome("a 9:16 caption is drawn clear of the narrator's rig", async () => {
    const t = film(1080, 1920);
    const { page } = await stageComposition(join(mkdtempSync(join(tmpdir(), "capnar-")), "c"), t, "file:///x");
    const browser = await openComposition({ url: `file://${page}`, width: 1080, height: 1920 });
    try {
      await browser.seek(2);
      const boxes = await browser.evaluate<Array<{ x: number; y: number; width: number; height: number }>>(`(() =>
        [document.querySelector("#cue-0 span"), document.querySelector("svg.rig")].map((e) => {
          const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };
        }))()`);
      expect(boxes[0]!.width).toBeGreaterThan(0);
      expect(meet(boxes[0]!, boxes[1]!)).toBe(false);
    } finally {
      await browser.close();
    }
  }, 30_000);

  withChrome("a caption over a white picture is still legible on a character film", async () => {
    const { findings } = await checkPixels(film(540, 960, NARRATOR_FRAME, "#ffffff"), { dir: mkdtempSync(join(tmpdir(), "capbg-")) });
    expect(findings.filter((f) => f.rule === "low_contrast" && f.level !== "info")).toEqual([]);
  }, 30_000);
});
