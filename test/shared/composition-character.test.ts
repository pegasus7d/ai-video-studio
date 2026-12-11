import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV2 } from "@core/timeline.ts";
import { requirements } from "@core/timeline-upgrade.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { findChrome, openComposition, type CompositionPage } from "@shared/browser-page.ts";

/**
 * A character on the canvas (plan 07 S11): the SVG rig is driven by the paused
 * timeline like everything else, and the Lottie walker by a seek adapter, so frame n
 * is the same pixels however the renderer got there. The browser half skips without
 * Chrome; the composition half always runs.
 */
const full = { x: 0, y: 0, w: 1, h: 1 };
const film = (character: Record<string, unknown>) => TimelineV2.parse({
  version: 2,
  canvas: { width: 320, height: 240, fps: 30 },
  assets: {},
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 3000,
    shots: [{ id: "a", startMs: 0, durationMs: 3000, elements: [
      { id: "bg", kind: "solid", color: "#203040", startMs: 0, durationMs: 3000, z: 0, frame: full }] }],
    overlays: [{ id: "pip", kind: "character", startMs: 0, durationMs: 3000, z: 2,
      frame: { x: 0.3, y: 0.05, w: 0.4, h: 0.9 }, ...character }],
    captions: { cues: [] },
  }],
  audio: [],
});
const talking = film({ characterId: "pip", gestures: [{ atMs: 1000, name: "wave" }], mouth: [[0, 0], [300, 3], [600, 1], [900, 0]] });
const walking = film({ characterId: "pip-walk" });
const html = (t: TimelineV2) => toCompositionV2(t, { assetBase: "file:///x" });

describe("a character element", () => {
  test("is something only the browser draws", () => {
    expect(requirements(talking).has("character")).toBe(true);
  });

  test("keeps the contract, as a rig and as a Lottie", () => {
    expect(contractProblems(html(talking))).toEqual([]);
    expect(contractProblems(html(walking))).toEqual([]);
  });

  test("a pose the rig does not define is refused, by name", () => {
    expect(() => html(film({ characterId: "pip", poses: [{ atMs: 0, name: "cartwheel" }] }))).toThrow(/cartwheel/u);
  });

  test("a Lottie character cannot be asked to gesture or talk: its acting is baked in", () => {
    expect(() => html(film({ characterId: "pip-walk", gestures: [{ atMs: 0, name: "wave" }] }))).toThrow(/pip-walk/u);
  });

  test("an id that is not a path component is refused by the parse", () => {
    expect(() => film({ characterId: "../agents" })).toThrow();
  });
});

const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

async function open(t: TimelineV2): Promise<CompositionPage> {
  const { page } = await stageComposition(mkdtempSync(join(tmpdir(), "character-")), t, "file:///x");
  return openComposition({ url: `file://${page}`, width: 320, height: 240 });
}
const at = async (p: CompositionPage, s: number) => { await p.seek(s); return Buffer.from(await p.png()); };

describe("a character in the browser", () => {
  withChrome("frame n of a walking rig twice is byte-identical, however it was reached", async () => {
    for (const t of [talking, walking]) {
      const p = await open(t);
      try {
        const first = await at(p, 1.3);
        const other = await at(p, 0.4);
        await at(p, 2.9);
        const again = await at(p, 1.3);
        expect(again.equals(first)).toBe(true);
        expect(other.equals(first)).toBe(false);
      } finally { await p.close(); }
    }
  }, 60_000);

  withChrome("the mouth is the track's level at that time", async () => {
    const p = await open(talking);
    try {
      const shown = async (s: number) => {
        await p.seek(s);
        const out: string[] = [];
        for (const m of [0, 1, 2, 3]) if (await p.style(`[data-el="pip"] [data-part="mouth-${m}"]`, "opacity") === "1") out.push(`mouth-${m}`);
        return out;
      };
      expect(await shown(0.1)).toEqual(["mouth-0"]);
      expect(await shown(0.4)).toEqual(["mouth-3"]);
      expect(await shown(0.7)).toEqual(["mouth-1"]);
      expect(await shown(1.0)).toEqual(["mouth-0"]);
    } finally { await p.close(); }
  }, 30_000);

  withChrome("a gesture moves its part at its cue and the rig returns to its pose after", async () => {
    const p = await open(talking);
    try {
      const arm = async (s: number) => { await p.seek(s); return p.rect(`[data-el="pip"] [data-part="arm-r"]`); };
      const rest = await arm(0.5);
      const up = await arm(1.5);
      const after = await arm(2.9);
      expect(up!.y).toBeLessThan(rest!.y - 10);
      expect(Math.abs(after!.y - rest!.y)).toBeLessThan(0.5);
    } finally { await p.close(); }
  }, 30_000);
});
