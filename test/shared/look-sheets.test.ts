import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTimeline } from "@core/timeline.ts";
import { findChrome } from "@shared/browser-page.ts";
import { probeFile } from "@shared/video-probe.ts";
import { solidPng } from "@shared/png.ts";
import { lookSheets } from "@shared/pixel-check/look.ts";

/**
 * `look_film`: three contact sheets for the person, boxes and numbers for the 7B
 * (which is text-only). One frame per shot; a strip across each seam; the shot
 * frames again at phone width, where a caption that reads on a laptop may not.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

describe("look_film's sheets", () => {
  withChrome("three sheets on disk, the phone one narrower, and the caption's box returned", async () => {
    const dir = mkdtempSync(join(tmpdir(), "look-"));
    writeFileSync(join(dir, "a.png"), solidPng(64, 64, { r: 20, g: 30, b: 40 }));
    const shot = (id: string, startMs: number) => ({ id, assetId: "a", startMs, durationMs: 1000,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.9, h: 0.9 } });
    const t = parseTimeline({
      version: 1, canvas: { width: 640, height: 360, fps: 30 }, assets: { a: "a.png" },
      segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 2000,
        shots: [shot("shot-0000", 0), shot("shot-0001", 1000)],
        captions: [{ text: "hello there", startMs: 100, endMs: 1900 }] }],
      audio: [],
    });
    const out = await lookSheets(t, { dir, assetBase: `file://${dir}` });
    for (const p of Object.values(out.sheets)) expect(existsSync(p)).toBe(true);
    expect(Object.keys(out.sheets).sort()).toEqual(["phone", "seams", "shots"]);
    const [shots, phone] = await Promise.all([probeFile(out.sheets.shots!), probeFile(out.sheets.phone!)]);
    expect(phone.width).toBeLessThan(shots.width);
    expect(out.boxes.some((b) => b.units.some((u) => u.text === "hello there"))).toBe(true);
  }, 60_000);
});
