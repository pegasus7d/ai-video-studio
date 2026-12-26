import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { TimelineV2 } from "@core/timeline.ts";
import { placedElements } from "@core/timeline-elements.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { probeFile } from "@shared/video-probe.ts";
import type { CompositionPage } from "@shared/browser-page.ts";
import type { FrameSource } from "@shared/frame-loop.ts";

/**
 * Video elements in the browser renderer (plan 07 §4.4, ADR 0023).
 *
 * Chrome never plays or seeks the clip. Its own seek was measured first (the
 * `footage` row in docs/experiments.md): repeatable, but at exactly n/fps a third of
 * frames were the previous one. ffmpeg extracts exactly the range the Timeline uses, one
 * file per film frame (`stepFilter`: speed and frame rate already in it), and before each screenshot the frame the film is at is put into the
 * element's <img>, so frame n of the film is a file — as deterministic as a still, and
 * independent of the browser's decoder.
 */
export interface Placement {
  readonly id: string;
  readonly assetId: string;
  /** Film time of the element's first frame. */
  readonly atMs: number;
  readonly inMs: number;
  readonly durationMs: number;
  readonly rate: number;
  /** A grey mask video drawn as the picture's alpha (ADR 0025), on the clip's own clock. */
  readonly matte?: string;
  /** Past its last frame the clip starts over (a cinemagraph, ADR 0030) instead of holding. */
  readonly loop?: boolean;
}

export interface Footage {
  readonly placements: ReadonlyArray<Placement>;
  readonly dir: string;
  /** Files extracted per placement, in the same order. */
  readonly counts: ReadonlyArray<number>;
  /** Mask files per placement; 0 where it has no matte. A short matte holds its last frame, as a short clip does. */
  readonly masks: ReadonlyArray<number>;
  readonly frames: number;
  readonly ms: number;
}

export function placements(t: TimelineV2): Placement[] {
  return t.segments.flatMap(placedElements).flatMap(({ element: e, atMs }) =>
    e.kind === "video" ? [{ id: e.id, assetId: e.assetId, atMs, inMs: e.inMs, durationMs: e.durationMs, rate: e.rate,
      ...(e.matte === undefined ? {} : { matte: e.matte }), ...(e.loop ? { loop: true } : {}) }] : []);
}

/** Which of `count` extracted frames source frame k shows: a loop starts over, anything else holds its last. */
export const shownFrame = (k: number, count: number, loop = false): number => (loop ? k % count : Math.min(k, count - 1));

/** Index into the placement's extracted frames, one per film frame, or undefined when it is off screen. */
export function sourceFrameAt(p: Placement, seconds: number, fps: number): number | undefined {
  const local = seconds * 1000 - p.atMs;
  if (local < -1e-6 || local >= p.durationMs - 1e-6) return undefined;
  // The epsilon is for n/fps landing a hair under a boundary in floating point.
  return Math.max(0, Math.floor((local * fps) / 1000 + 1e-6));
}

/**
 * The filter that gives one frame per film frame, each the same distance on in the source
 * (owner rule, 2026-12-26; ADR 0040). `step` is source frames per film frame. A whole step
 * takes every step-th frame; anything else is motion-interpolated, never dropped or repeated
 * by time, which steps 1,2,1,2 (judder). A step so near whole that the clip ends within half
 * a frame of its sound (29.97 in 30) counts as whole. A variable-rate clip has no fixed step.
 */
export function stepFilter(src: { fps: number; vfr: boolean }, rate: number, fps: number, frames: number): { filter: string; even: boolean } {
  const step = (src.fps * rate) / fps;
  const whole = Math.round(step);
  if (!src.vfr && whole >= 1 && Math.abs(step - whole) * frames < 0.5) return { filter: `select=not(mod(n\\,${whole}))`, even: true };
  // The clone feeds the interpolator past the clip's end, so its last frames are not lost.
  return { filter: `tpad=stop=4:stop_mode=clone,settb=AVTB,setpts=(PTS-STARTPTS)/${rate},minterpolate=fps=${fps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1`, even: false };
}

const pad = (n: number): string => String(n).padStart(6, "0");
const frameFile = (dir: string, i: number, k: number, kind = "v"): string => join(dir, `${kind}${i}`, `${pad(k)}.${kind === "m" ? "png" : "jpg"}`);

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
  const masks: number[] = [];
  const extract = async (src: string, out: string, p: Placement, file: string) => {
    await mkdir(out, { recursive: true });
    const frames = Math.max(1, Math.ceil((p.durationMs * fps) / 1000 - 1e-6));
    const { filter, even } = stepFilter(await probeFile(src), p.rate, fps, frames);
    await runOrThrow(ffmpeg, [
      "-y", "-hide_banner", "-loglevel", "error", "-nostdin",
      // An interpolated loop is unrolled first, so the seam is stepped over like any other frame.
      ...(p.loop && !even ? ["-stream_loop", "-1"] : []),
      "-ss", String(p.inMs / 1000), "-i", src, "-frames:v", String(frames), "-fps_mode", "passthrough",
      "-an", "-vf", `scale=${width}:-2,${filter}`, "-q:v", "2", "-start_number", "0", join(out, file),
    ]);
  };
  for (const [i, p] of list.entries()) {
    const out = join(dir, `v${i}`);
    await extract(pathOf(p.assetId), out, p, "%06d.jpg");
    // The matte at the same seek, rate and size, so mask frame k is picture frame k. PNG: an edge must not ring.
    if (p.matte !== undefined) await extract(pathOf(p.matte), join(dir, `m${i}`), p, "%06d.png");
    masks.push(p.matte === undefined ? 0 : (await readdir(join(dir, `m${i}`))).length);
    counts.push((await readdir(out)).length);
    if (counts[i] === 0) throw new Error(`no frames extracted for video ${p.id}: is ${p.inMs} ms inside the clip?`);
  }
  return { placements: list, dir, counts, masks, frames: counts.reduce((a, b) => a + b, 0), ms: Date.now() - started };
}

/** The page, with each video element showing its frame for the moment just seeked. */
export function withFootage(page: CompositionPage, footage: Footage, fps: number): FrameSource {
  const shown = new Map<number, string>();
  return {
    async seek(seconds) {
      await page.seek(seconds);
      const swaps: Array<[string, string, string]> = [];
      for (const [i, p] of footage.placements.entries()) {
        const k = sourceFrameAt(p, seconds, fps);
        if (k === undefined) continue;
        // A clip shorter than its element holds its last frame rather than going blank, or loops.
        const at = shownFrame(k, footage.counts[i] ?? 1, p.loop);
        const src = `file://${frameFile(footage.dir, i, at)}`;
        if (shown.get(i) === src) continue;
        shown.set(i, src);
        swaps.push([p.id, src, p.matte === undefined ? "" : `file://${frameFile(footage.dir, i, Math.min(at, (footage.masks[i] ?? 1) - 1), "m")}`]);
      }
      if (swaps.length === 0) return;
      await page.evaluate(`(async () => {
        const swaps = ${JSON.stringify(swaps)};
        const els = [...document.querySelectorAll("[data-el]")];
        await Promise.all(swaps.map(async ([id, src, mask]) => {
          // Every <img class=vid> of the element: a "blur" fit is the frame twice, fill and picture.
          const imgs = [...(els.find((e) => e.getAttribute("data-el") === id)?.querySelectorAll("img.vid") ?? [])];
          if (imgs.length === 0) throw new Error("no <img class=vid> for video " + id);
          if (mask) {
            const m = new Image(); m.src = mask; await m.decode();
            imgs[0].style.maskImage = "url('" + mask + "')";
          }
          await Promise.all(imgs.map((img) => { img.src = src; return img.decode(); }));
        }));
      })()`);
    },
    shot: () => page.shot(),
  };
}
