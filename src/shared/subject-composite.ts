import { hashJson, type Hash } from "@core/hash.ts";
import type { SubjectPick } from "@shared/subject-library.ts";

/**
 * A 3D subject's loop over its shot's picture (ADR 0033). Blender renders the animal alone,
 * in a square; ffmpeg places, sizes, turns and moves it. So one render serves every shot and
 * film that wants that clip from that camera in that light.
 */
export interface SubjectLoop {
  readonly action: string; readonly camera: string; readonly light: string; readonly frames: number;
  readonly size: number; readonly scale: number; readonly yaw: number; readonly colours: Readonly<Record<string, string>>;
}

/** The cache key: everything that changes a pixel, by content — the asset's bytes, the script's, and which Blender. */
export const loopKey = (l: SubjectLoop & { assetHash: Hash; script: Hash; blender: string }): Hash => hashJson(l);

/** The job `sidecars/blender_scene.py` reads. */
export const loopJob = (l: SubjectLoop & { file: string; grounded: boolean; outDir: string }) => ({
  asset: l.file, action: l.action, camera: l.camera, light: l.light, frames: l.frames, size: l.size,
  scale: l.scale, yaw: l.yaw, colours: l.colours, grounded: l.grounded, samples: 16, outDir: l.outDir,
});

/** A clip's frames in the file (24 fps) as frames of the film: the same seconds. */
export const sourceToOutput = (frames: number, fps: number): number => Math.max(2, Math.round((frames * fps) / 24));

/** The plate's light as one of nine names, from a small rgb24 thumbnail: few enough that loops are still shared. */
export function lightOf(rgb: Uint8Array): string {
  const mean = [0, 1, 2].map((c) => rgb.reduce((s, v, i) => (i % 3 === c ? s + v : s), 0) / Math.max(1, rgb.length / 3));
  const [r, g, b] = mean as [number, number, number];
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return `${luma >= 120 ? "day" : luma >= 60 ? "dusk" : "night"}-${r - b > 25 ? "warm" : r - b < -25 ? "cool" : "neutral"}`;
}

/** The shortest clip of a subject that stays put: its slow bob takes this long. */
const HOVER_S = 3;

/**
 * Frames in the clip. Staying put: whole loops, so compose can repeat it unseen. Travelling:
 * the whole shot, because a repeat would jump the subject back to where it started.
 */
export function compositeFrames(o: { frames: number; fps: number; durationMs: number; travel: SubjectPick["travel"] }): number {
  return o.travel === "none" ? o.frames * Math.ceil((HOVER_S * o.fps) / o.frames) : Math.ceil((o.durationMs / 1000) * o.fps);
}

/** The subject's centre, as shares of the frame; low enough to be in the picture, high enough for the captions. */
const X = { left: 0.32, right: 0.68 };
const at = (p: SubjectPick["placement"]): [number, number] => [
  p.endsWith("left") ? X.left : p.endsWith("right") ? X.right : 0.5,
  p.startsWith("upper") ? 0.3 : p === "lower" ? 0.58 : 0.44,
];
const GROUND_Y = 0.6;
/** How far a travelling subject goes, as a share of the frame. */
const TRAVEL = 0.4;
const n3 = (x: number) => x.toFixed(3);

/** ffmpeg argv: the plate filled to the canvas, the subject over it, silent. */
export function compositeArgs(o: { plate: string; framesDir: string; out: string; width: number; height: number; fps: number;
  frames: number; durationMs: number; pick: SubjectPick; grounded?: boolean }): string[] {
  const { pick, width: w, height: h, fps } = o;
  const total = compositeFrames({ frames: o.frames, fps, durationMs: o.durationMs, travel: pick.travel });
  const side = 2 * Math.round((Math.min(w, h) * pick.scale) / 2);
  const [x, placed] = at(pick.placement);
  const y = o.grounded === true ? GROUND_Y : placed;
  // It is drawn facing right: turned to go left, and, going nowhere, to look into the frame.
  const flip = pick.travel === "right-to-left" || (pick.travel !== "left-to-right" && x > 0.5);
  // -0.5 to 0.5 over the clip.
  const go = `(n/${total}-0.5)*${TRAVEL}`;
  const dx = pick.travel === "left-to-right" ? `+W*${go}` : pick.travel === "right-to-left" ? `-W*${go}` : "";
  const dy = pick.travel === "rise" ? `-H*${go}` : pick.travel === "fall" ? `+H*${go}`
    : o.grounded === true ? "" : `+H*0.008*sin(2*PI*n/${pick.travel === "none" ? total : HOVER_S * fps})`;
  const graph = `[0:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1[p];` +
    `[1:v]${flip ? "hflip," : ""}scale=${side}:${side}:flags=lanczos[s];` +
    `[p][s]overlay=x='W*${n3(x)}-w/2${dx}':y='H*${n3(y)}-h/2${dy}':format=auto[v]`;
  return ["-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-framerate", String(fps), "-i", o.plate,
    "-loop", "1", "-framerate", String(fps), "-i", `${o.framesDir}/%04d.png`, "-filter_complex", graph, "-map", "[v]",
    "-frames:v", String(total), "-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", o.out];
}
