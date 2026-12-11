import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { TimelineV2 } from "@core/timeline.ts";
import { placedElements } from "@core/timeline-elements.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import type { CompositionPage } from "@shared/browser-page.ts";
import type { FrameSource } from "@shared/frame-loop.ts";

/**
 * Video elements in the browser renderer (plan 07 §4.4, ADR 0023).
 *
 * Chrome never plays or seeks the clip. Its own seek was measured first (the
 * `footage` row in docs/experiments.md): repeatable, but a third of frames one off at
 * a frame boundary and up to 257 frames off on a clip with one keyframe. So ffmpeg
 * extracts exactly the range the Timeline uses, at the film's fps, and before each
 * screenshot the frame the film is at is put into the element's <img>. Frame n of the
 * film is then a file, which is as deterministic as an image shot.
 */
export interface Placement {
  readonly id: string;
  readonly assetId: string;
  /** Film time of the element's first frame. */
  readonly atMs: number;
  readonly inMs: number;
  readonly durationMs: number;
  readonly rate: number;
}

export interface Footage {
  readonly placements: ReadonlyArray<Placement>;
  readonly dir: string;
  /** Files extracted per placement, in the same order. */
  readonly counts: ReadonlyArray<number>;
  readonly frames: number;
  readonly ms: number;
}

export function placements(t: TimelineV2): Placement[] {
  return t.segments.flatMap(placedElements).flatMap(({ element: e, atMs }) =>
    e.kind === "video" ? [{ id: e.id, assetId: e.assetId, atMs, inMs: e.inMs, durationMs: e.durationMs, rate: e.rate }] : []);
}

/** Index into the placement's extracted frames, or undefined when it is off screen. */
export function sourceFrameAt(p: Placement, seconds: number, fps: number): number | undefined {
  const local = seconds * 1000 - p.atMs;
  if (local < -1e-6 || local >= p.durationMs - 1e-6) return undefined;
  // The epsilon is for n/fps landing a hair under a boundary in floating point.
  return Math.max(0, Math.floor((local * p.rate * fps) / 1000 + 1e-6));
}

const pad = (n: number): string => String(n).padStart(6, "0");
const frameFile = (dir: string, i: number, k: number): string => join(dir, `v${i}`, `${pad(k)}.jpg`);

/**
 * Only the range each element uses, at the render's width. Accurate seek (`-ss` before
 * `-i` re-decodes from the keyframe), rotation applied by the decoder.
 * ponytail: full canvas width for every element; size to the element's box when a
 * picture-in-picture film makes the scratch measurably large.
 */
export async function extractFootage(t: TimelineV2, pathOf: (assetId: string) => string,
  dir: string, scale: number): Promise<Footage> {
  const started = Date.now();
  const { path: ffmpeg } = await resolveFfmpeg();
  const { fps } = t.canvas;
  const width = Math.max(2, Math.round((t.canvas.width * scale) / 2) * 2);
  const list = placements(t);
  const counts: number[] = [];
  for (const [i, p] of list.entries()) {
    const out = join(dir, `v${i}`);
    await mkdir(out, { recursive: true });
    await runOrThrow(ffmpeg, [
      "-y", "-hide_banner", "-loglevel", "error", "-nostdin",
      "-ss", String(p.inMs / 1000), "-i", pathOf(p.assetId), "-t", String((p.durationMs * p.rate) / 1000),
      "-an", "-vf", `fps=${fps},scale=${width}:-2`, "-q:v", "2", "-start_number", "0", join(out, "%06d.jpg"),
    ]);
    counts.push((await readdir(out)).length);
    if (counts[i] === 0) throw new Error(`no frames extracted for video ${p.id}: is ${p.inMs} ms inside the clip?`);
  }
  return { placements: list, dir, counts, frames: counts.reduce((a, b) => a + b, 0), ms: Date.now() - started };
}

/** The page, with each video element showing its frame for the moment just seeked. */
export function withFootage(page: CompositionPage, footage: Footage, fps: number): FrameSource {
  const shown = new Map<number, string>();
  return {
    async seek(seconds) {
      await page.seek(seconds);
      const swaps: Array<[string, string]> = [];
      for (const [i, p] of footage.placements.entries()) {
        const k = sourceFrameAt(p, seconds, fps);
        if (k === undefined) continue;
        // A clip shorter than its element holds its last frame rather than going blank.
        const src = `file://${frameFile(footage.dir, i, Math.min(k, (footage.counts[i] ?? 1) - 1))}`;
        if (shown.get(i) === src) continue;
        shown.set(i, src);
        swaps.push([p.id, src]);
      }
      if (swaps.length === 0) return;
      await page.evaluate(`(async () => {
        const swaps = ${JSON.stringify(swaps)};
        const els = [...document.querySelectorAll("[data-el]")];
        await Promise.all(swaps.map(([id, src]) => {
          const img = els.find((e) => e.getAttribute("data-el") === id)?.querySelector("img.vid");
          if (!img) throw new Error("no <img class=vid> for video " + id);
          img.src = src;
          return img.decode();
        }));
      })()`);
    },
    shot: () => page.shot(),
  };
}
