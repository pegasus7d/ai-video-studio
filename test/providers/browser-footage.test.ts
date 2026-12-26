import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV2 } from "@core/timeline.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { extractFootage, placements, shownFrame, sourceFrameAt, withFootage } from "@shared/footage.ts";
import { vendorRuntime } from "@shared/composition/stage.ts";

/**
 * A video element in the browser renderer (plan 07 §4.4, S6): Chrome never seeks the
 * clip. ffmpeg extracts one file per film frame, and before each screenshot the
 * frame the film is at is swapped in. The clip paints its own frame index as a colour
 * (red = n mod 16, green = n div 16), so the screenshot says which source frame it is.
 */
const full = { x: 0, y: 0, w: 1, h: 1 };
const film = (rate = 1, inMs = 0) => TimelineV2.parse({
  version: 2, canvas: { width: 320, height: 180, fps: 30 }, assets: { clip: "clip.mp4" },
  segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 3000, captions: { cues: [] }, shots: [
    { id: "lead", startMs: 0, durationMs: 1000, elements: [
      { id: "black", kind: "solid", color: "#000000", startMs: 0, durationMs: 1000, z: 0, frame: full }] },
    { id: "clip", startMs: 1000, durationMs: 2000, elements: [
      { id: "v", kind: "video", assetId: "clip", inMs, rate, startMs: 0, durationMs: 2000, z: 0, frame: full }] },
  ] }],
  audio: [],
});

describe("which source frame a film frame shows", () => {
  test("a looping clip shorter than its element starts over; any other holds its last frame (i2v #8)", () => {
    expect(shownFrame(40, 37, true)).toBe(3);
    expect(shownFrame(36, 37, true)).toBe(36);
    expect(shownFrame(40, 37, false)).toBe(36);
    const looped = TimelineV2.parse({ ...film(), segments: film().segments.map((g) => ({ ...g, shots: g.shots.map((s) => ({ ...s,
      elements: s.elements.map((e) => (e.kind === "video" ? { ...e, loop: true } : e)) })) })) });
    expect(placements(looped)[0]!.loop).toBe(true);
  });

  test("frame 45 of a 30 fps film, with the clip placed at 1 s, is source frame 15", () => {
    const [p] = placements(film());
    expect(sourceFrameAt(p!, 45 / 30, 30)).toBe(15);
    // Exactly on a boundary, where floating point would otherwise say 0.9999.
    expect(sourceFrameAt(p!, 31 / 30, 30)).toBe(1);
  });

  test("before or after the clip there is no frame; rate and in-point are in the extraction, not the index", () => {
    const [p] = placements(film());
    expect(sourceFrameAt(p!, 0.5, 30)).toBeUndefined();
    expect(sourceFrameAt(p!, 3, 30)).toBeUndefined();
    expect(sourceFrameAt(placements(film(2))[0]!, 1.5, 30)).toBe(15);
    expect(sourceFrameAt(placements(film(1, 1000))[0]!, 1.5, 30)).toBe(15);
  });
});

const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

/** The mean colour of an image, through ffmpeg: the screenshot is JPEG. */
async function frameIn(image: Uint8Array, ffmpeg: string): Promise<number> {
  const proc = Bun.spawn([ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-i", "-",
    "-vf", "scale=1:1:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdin: image, stdout: "pipe" });
  const [r, g] = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  return Math.round((r! - 8) / 16) + 16 * Math.round((g! - 8) / 16);
}

describe("browser/hyperframes draws a video element from extracted frames", () => {
  withChrome("film frame 45 is source frame 15, twice, byte-identical", async () => {
    const { path: ffmpeg } = await resolveFfmpeg();
    const dir = mkdtempSync(join(tmpdir(), "avs-footage-"));
    await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
      "color=black:s=320x180:r=30:d=3,format=rgb24,geq=r='mod(N,16)*16+8':g='mod(floor(N/16),16)*16+8':b=128",
      "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", join(dir, "clip.mp4")]);
    vendorRuntime(dir);
    const t = film();
    writeFileSync(join(dir, "index.html"), toCompositionV2(t, { assetBase: `file://${dir}` }));

    const footage = await extractFootage(t, (id) => join(dir, t.assets[id]!), join(dir, "frames"), 1);
    expect(footage.frames).toBe(60);
    const page = await openComposition({ url: `file://${join(dir, "index.html")}`, width: 320, height: 180 });
    try {
      const source = withFootage(page, footage, 30);
      await source.seek(45 / 30);
      const first = await source.shot();
      await source.seek(2.5);
      await source.seek(45 / 30);
      const again = await source.shot();
      expect(await frameIn(first, ffmpeg)).toBe(15);
      expect(Buffer.from(again).equals(Buffer.from(first))).toBe(true);
    } finally { await page.close(); }
  }, 60_000);
});

describe("a 16:9 clip on a 9:16 canvas (owner, S14 V3)", () => {
  // The clip is bright orange; with `contain` the bars above and below it are black.
  // `blur` fills them with a blurred, darkened cover of the same frame.
  withChrome("fitted `blur`, the band above the clip is not black", async () => {
    const { path: ffmpeg } = await resolveFfmpeg();
    const dir = mkdtempSync(join(tmpdir(), "avs-footage-blur-"));
    await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=0xff8000:s=320x180:r=30:d=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, "clip.mp4")]);
    vendorRuntime(dir);
    const top = async (fit: "contain" | "blur") => {
      const t = TimelineV2.parse({
        version: 2, canvas: { width: 180, height: 320, fps: 30 }, assets: { clip: "clip.mp4" },
        segments: [{ id: "body", kind: "body", startMs: 0, durationMs: 1000, captions: { cues: [] }, shots: [
          { id: "clip", startMs: 0, durationMs: 1000, elements: [
            { id: "v", kind: "video", assetId: "clip", inMs: 0, rate: 1, fit, startMs: 0, durationMs: 1000, z: 0, frame: full }] }] }],
        audio: [],
      });
      writeFileSync(join(dir, `${fit}.html`), toCompositionV2(t, { assetBase: `file://${dir}` }));
      const footage = await extractFootage(t, (id) => join(dir, t.assets[id]!), join(dir, `frames-${fit}`), 1);
      const page = await openComposition({ url: `file://${join(dir, `${fit}.html`)}`, width: 180, height: 320 });
      try {
        const source = withFootage(page, footage, 30);
        await source.seek(0.5);
        // The top 40 rows, averaged to one pixel: the bar above a contained 16:9 clip.
        const proc = Bun.spawn([ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-i", "-",
          "-vf", "crop=180:40:0:0,scale=1:1:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdin: await source.shot(), stdout: "pipe" });
        return [...new Uint8Array(await new Response(proc.stdout).arrayBuffer())];
      } finally { await page.close(); }
    };
    expect(Math.max(...(await top("contain")))).toBeLessThan(10);
    const [r, g] = await top("blur");
    expect(r).toBeGreaterThan(60);
    expect(g).toBeGreaterThan(20);
  }, 60_000);
});
