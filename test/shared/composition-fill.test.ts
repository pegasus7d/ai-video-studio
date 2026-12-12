import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV1, TimelineV2 } from "@core/timeline.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { solidPng } from "@shared/png.ts";

/**
 * A picture whose shape is not its frame's (report youtube-look §1.6) — a supplied 4:3
 * photo in a 16:9 film, a landscape still in a Short — is drawn whole over a blurred
 * cover of itself, not cropped to the middle. A picture of the frame's shape is drawn
 * as before. The page decides from the decoded picture, before the first frame.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

const v1 = (w: number, h: number) => TimelineV1.parse({
  version: 1, canvas: { width: w, height: h, fps: 30 }, assets: { i: "i.png" },
  segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 2000,
    shots: [{ id: "s0", assetId: "i", startMs: 0, durationMs: 2000, from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.9, h: 0.9 } }],
    captions: [] }],
  audio: [],
});
const v2 = (w: number, h: number) => TimelineV2.parse({
  version: 2, canvas: { width: w, height: h, fps: 30 }, assets: { i: "i.png" },
  segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 2000,
    shots: [{ id: "a", startMs: 0, durationMs: 2000, elements: [
      { id: "pic", kind: "image", assetId: "i", startMs: 0, durationMs: 2000, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 } }] }],
    overlays: [{ id: "t", kind: "text", text: "Winter", role: "label", startMs: 0, durationMs: 1000, z: 5, frame: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 } }],
    captions: { cues: [] } }],
  audio: [],
});

/** How the picture is drawn at 1 s: the sharp layer's fit and whether a blurred one shows. */
async function drawn(film: TimelineV1 | TimelineV2, pic: [number, number]): Promise<{ fit: string; blurred: boolean }> {
  const dir = mkdtempSync(join(tmpdir(), "fill-"));
  writeFileSync(join(dir, "i.png"), solidPng(pic[0], pic[1], { r: 200, g: 120, b: 40 }));
  const { page } = await stageComposition(dir, film, `file://${dir}`);
  const b = await openComposition({ url: `file://${page}`, width: film.canvas.width, height: film.canvas.height });
  try {
    await b.seek(1);
    return JSON.parse(await b.evaluate<string>(`JSON.stringify((() => {
      const imgs = [...document.querySelectorAll("#root img")];
      const sharp = imgs.find((i) => !i.classList.contains("bg"));
      const bg = imgs.find((i) => i.classList.contains("bg"));
      return { fit: getComputedStyle(sharp).objectFit,
               blurred: bg !== undefined && bg.checkVisibility({ visibilityProperty: true, opacityProperty: true }) };
    })())`)) as { fit: string; blurred: boolean };
  } finally {
    await b.close();
  }
}

describe("a picture of another shape", () => {
  for (const [name, film] of [["v1", v1], ["v2", v2]] as const) {
    withChrome(`${name}: a 4:3 picture in a 16:9 film is drawn whole over a blur of itself`, async () => {
      expect(await drawn(film(640, 360), [400, 300])).toEqual({ fit: "contain", blurred: true });
    }, 30_000);
    withChrome(`${name}: a 16:9 picture in a Short is too`, async () => {
      expect(await drawn(film(360, 640), [640, 360])).toEqual({ fit: "contain", blurred: true });
    }, 30_000);
    withChrome(`${name}: a picture of the frame's shape, within rounding, fills it as before`, async () => {
      expect(await drawn(film(640, 360), [1920, 1088])).toEqual({ fit: "cover", blurred: false });
    }, 30_000);
  }
});
