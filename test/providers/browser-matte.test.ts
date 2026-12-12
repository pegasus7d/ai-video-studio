import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TimelineV2 } from "@core/timeline.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { extractFootage, withFootage } from "@shared/footage.ts";

/**
 * The matte sandwich (plan 07 §4.7, S13, ADR 0025): footage, the effect's `behind`
 * half, the person (the clip again, drawn through its matte), the `front` half. The
 * clip is red, the stars green, and a matte that is all person hides every star
 * behind it. A matte with no person shows them, so the test is not passing because
 * the behind half draws nothing.
 */
const full = { x: 0, y: 0, w: 1, h: 1 };
const stars = (layer: "behind" | "front", z: number) => ({
  id: `stars-${layer}`, kind: "block", blockId: "star-particles", layer, startMs: 0, durationMs: 1000, z, frame: full,
  params: { color: "#00ff00", count: 200, size: 0.02 },
});
const film = (layers: Array<"behind" | "front">) => TimelineV2.parse({
  version: 2, canvas: { width: 320, height: 180, fps: 30 }, assets: { clip: "clip.mp4", matte: "matte.mkv" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs: 1000, captions: { cues: [] },
    shots: [{ id: "clip", startMs: 0, durationMs: 1000, elements: [
      { id: "v", kind: "video", assetId: "clip", startMs: 0, durationMs: 1000, z: 0, frame: full }] }],
    overlays: [
      ...(layers.includes("behind") ? [stars("behind", 10)] : []),
      { id: "person", kind: "video", assetId: "clip", matte: "matte", startMs: 0, durationMs: 1000, z: 11, frame: full },
      ...(layers.includes("front") ? [stars("front", 12)] : []),
    ],
  }],
  audio: [],
});

const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

/** Pixels that are clearly green: a star, never the red clip. */
async function greenPixels(image: Uint8Array, ffmpeg: string): Promise<number> {
  const proc = Bun.spawn([ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-i", "-",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdin: image, stdout: "pipe" });
  const px = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  let n = 0;
  for (let i = 0; i < px.length; i += 3) if (px[i + 1]! > 128 && px[i]! < 128) n++;
  return n;
}

async function render(person: "white" | "black", layers: Array<"behind" | "front">): Promise<number> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const dir = mkdtempSync(join(tmpdir(), "avs-matte-"));
  const lavfi = (src: string, out: string, codec: string[]) => runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", src, ...codec, join(dir, out)]);
  await lavfi("color=red:s=320x180:r=30:d=1", "clip.mp4", ["-c:v", "libx264", "-pix_fmt", "yuv420p"]);
  await lavfi(`color=${person}:s=160x90:r=10:d=1`, "matte.mkv", ["-c:v", "ffv1", "-pix_fmt", "gray"]);
  mkdirSync(join(dir, "vendor"));
  copyFileSync(join(process.cwd(), "node_modules", "gsap", "dist", "gsap.min.js"), join(dir, "vendor", "gsap.min.js"));
  const t = film(layers);
  writeFileSync(join(dir, "index.html"), toCompositionV2(t, { assetBase: `file://${dir}` }));
  const footage = await extractFootage(t, (id) => join(dir, t.assets[id]!), join(dir, "frames"), 1);
  const page = await openComposition({ url: `file://${join(dir, "index.html")}`, width: 320, height: 180 });
  try {
    const source = withFootage(page, footage, 30);
    await source.seek(0.5);
    return await greenPixels(await source.shot(), ffmpeg);
  } finally { await page.close(); }
}

describe("the matte sandwich", () => {
  withChrome("a `behind` particle under the matte is not visible; a `front` one is", async () => {
    expect(await render("black", ["behind"])).toBeGreaterThan(50);
    expect(await render("white", ["behind"])).toBe(0);
    expect(await render("white", ["front"])).toBeGreaterThan(50);
  }, 90_000);
});
