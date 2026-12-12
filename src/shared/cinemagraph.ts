import { readFile, rm } from "node:fs/promises";
import { runOrThrow } from "@core/sidecar.ts";

/**
 * The model's clip made into a seamless cinemagraph loop (ADR 0030, i2v #8): a content pop
 * softened, flicker evened out, colour put back to the still's, the last frames crossfaded
 * into the first, and, for a long shot, slowed 2x by motion interpolation. Never played
 * backwards: a rewind reads as a glitch. Compose loops the result across the whole shot.
 */

/** Frames the seam crossfades over: the last 12 into the first 12, as measured (i2v #8). */
const SEAM = 12;
const seamOf = (frames: number) => Math.min(SEAM, Math.floor(frames / 4));

/**
 * Frames dropped from the front before anything else (quality plan 2, C). Frame 0 is the
 * still almost unchanged; every later frame is brighter and softer, with a step at 0->1
 * (2-3x the clip's median) and a smaller one at 4->5, where the next group of four
 * begins. Dropping five removes both and the steepest part of the brightness ramp. A clip
 * too short to spare them keeps them all.
 */
const HEAD = 5;
const headOf = (frames: number) => (frames >= 4 * HEAD ? HEAD : 0);
const keptOf = (frames: number) => frames - headOf(frames);

/** Frames in one period of the loop: the seam folds the tail into the head; slow doubles it. */
export const loopFrames = (frames: number, slow: boolean) => (keptOf(frames) - seamOf(keptOf(frames))) * (slow ? 2 : 1);

/**
 * The clip check (ADR 0031 and addendum), measured on 13 clips labelled by eye
 * (`test/fixtures/clip-check-set.ts`). Below this share moving, a still: the gentlest keep moved 18 %.
 */
export const MIN_MOVING_AREA = 0.05;
/** Above this grey drift (first to last frame), the picture turned into another: keeps up to 15.4, drops 31.1+. */
export const MAX_DRIFT = 25;
/** Above this colour drift, the picture changed colour (lava orange -> purple: 9.2). Keeps measured up to 5.4. */
export const MAX_COLOUR_DRIFT = 7;
/**
 * A pixel moves when its grey level, the frame's mean removed, varies by more than this
 * (standard deviation). Low on purpose: mist and smoke vary by 2-3. Measured, a pixel
 * threshold relative to the clip's own frame-to-frame noise lost the mist (2 %).
 */
const MOVING_SD = 1.5;

const grey = (f: Uint8Array): Float64Array => {
  const g = new Float64Array(Math.floor(f.length / 3));
  for (let p = 0; p < g.length; p++) g[p] = 0.299 * f[3 * p]! + 0.587 * f[3 * p + 1]! + 0.114 * f[3 * p + 2]!;
  return g;
};

/** Share of pixels (0-1) whose grey level varies over the clip once each frame's mean is removed (rgb24). */
export function movingArea(frames: ReadonlyArray<Uint8Array>): number {
  const g = frames.map(grey).map((f) => {
    const mean = f.reduce((a, x) => a + x, 0) / Math.max(1, f.length);
    return f.map((x) => x - mean);
  });
  const n = g[0]?.length ?? 0;
  if (g.length < 2 || n === 0) return 0;
  let moving = 0;
  for (let p = 0; p < n; p++) {
    const mean = g.reduce((a, f) => a + f[p]!, 0) / g.length;
    const sd = Math.sqrt(g.reduce((a, f) => a + (f[p]! - mean) ** 2, 0) / g.length);
    if (sd > MOVING_SD) moving++;
  }
  return moving / n;
}

/** Mean absolute grey difference between the first and the last frame (rgb24). */
export function drift(frames: ReadonlyArray<Uint8Array>): number {
  const [a, b] = [frames[0], frames.at(-1)];
  if (a === undefined || b === undefined) return 0;
  const [x, y] = [grey(a), grey(b)];
  return x.reduce((s, v, p) => s + Math.abs(v - y[p]!), 0) / Math.max(1, x.length);
}

/** Mean absolute change of a pixel's colour (r - g, b - g: brightness cancels) between two rgb24 frames. */
const chromaDiff = (x: Uint8Array, y: Uint8Array) => {
  let s = 0;
  for (let p = 0; p + 2 < x.length; p += 3) {
    s += Math.abs(x[p]! - x[p + 1]! - (y[p]! - y[p + 1]!)) + Math.abs(x[p + 2]! - x[p + 1]! - (y[p + 2]! - y[p + 1]!));
  }
  return s / Math.max(1, (x.length / 3) * 2);
};

/** The largest colour change between the first, middle and last frame (rgb24): what the grey drift cannot see. */
export function colourDrift(frames: ReadonlyArray<Uint8Array>): number {
  const [a, m, z] = [frames[0], frames[Math.floor(frames.length / 2)], frames.at(-1)];
  if (a === undefined || m === undefined || z === undefined) return 0;
  return Math.max(chromaDiff(a, m), chromaDiff(m, z), chromaDiff(a, z));
}

/** Why a clip is declined, or undefined to keep it. */
export function clipVerdict(m: { movingArea: number; drift: number; colourDrift: number }): string | undefined {
  return m.movingArea < MIN_MOVING_AREA ? `almost nothing moved (${Math.round(m.movingArea * 100)} %)`
    : m.drift > MAX_DRIFT ? "the picture changed"
      : m.colourDrift > MAX_COLOUR_DRIFT ? "the colour changed" : undefined;
}

/** The clip check's three measures of a raw clip's rgb24 frames: motion and colour over the kept frames, drift over all. */
export function measureClip(all: ReadonlyArray<Uint8Array>): { movingArea: number; drift: number; colourDrift: number } {
  const kept = all.slice(headOf(all.length));
  return { movingArea: movingArea(kept), drift: drift(all), colourDrift: colourDrift(kept) };
}

/** Mean absolute difference between each frame and the next (equal-length byte arrays). */
export function frameSteps(frames: ReadonlyArray<Uint8Array>): number[] {
  return frames.slice(1).map((f, i) => {
    const prev = frames[i]!;
    let sum = 0;
    for (let k = 0; k < f.length; k++) sum += Math.abs(f[k]! - prev[k]!);
    return sum / f.length;
  });
}

/**
 * Steps over 3x the clip's median: a content pop (i2v #8 measured 9.0 against a median 1.6).
 * Returns i for a pop from frame i to i+1. Under 1 grey level is never a pop, so a still clip is not all pops.
 */
export function glitches(steps: ReadonlyArray<number>, k = 3): number[] {
  const sorted = [...steps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return steps.flatMap((s, i) => (s > k * median && s > 1 ? [i] : []));
}

export interface ColourMatch { readonly gain: readonly [number, number, number]; readonly offset: readonly [number, number, number] }

/**
 * Per channel, the gain and offset taking the kept frames' mean and spread to the still's
 * (rgb24 bytes): the clip brightens after frame 0, and the still is under the clip as its
 * fallback. Over all the frames the loop plays, not frame 0, which already is the still
 * (quality plan 2, C). Clamped to a gentle correction — a wrong one is worse than none.
 */
export function colourMatch(frames: ReadonlyArray<Uint8Array>, still: Uint8Array): ColourMatch {
  const pooled = new Uint8Array(frames.reduce((n, f) => n + f.length, 0));
  frames.reduce((at, f) => (pooled.set(f, at), at + f.length), 0);
  const stats = (b: Uint8Array, c: number) => {
    const v = b.filter((_, i) => i % 3 === c);
    const mean = v.reduce((a, x) => a + x, 0) / Math.max(1, v.length);
    return { mean, sd: Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, v.length)) };
  };
  const per = [0, 1, 2].map((c) => {
    const [f, s] = [stats(pooled, c), stats(still, c)];
    const gain = f.sd < 1 ? 1 : Math.min(1.25, Math.max(0.8, s.sd / f.sd));
    return [Math.round(gain * 1000) / 1000, Math.round(Math.min(40, Math.max(-40, s.mean - gain * f.mean)) * 10) / 10] as const;
  });
  return { gain: [per[0]![0], per[1]![0], per[2]![0]], offset: [per[0]![1], per[1]![1], per[2]![1]] };
}

const n4 = (x: number) => x.toFixed(4);

/** ffmpeg argv: colour match, de-glitch, deflicker, the seam crossfade, and the optional 2x slow loop. */
export function loopArgs(o: { src: string; out: string; frames: number; fps: number; glitches: ReadonlyArray<number>;
  colour?: ColourMatch | undefined; slow: boolean }): string[] {
  const kept = keptOf(o.frames);
  const seam = seamOf(kept);
  const period = kept - seam;
  const g = o.colour?.gain, f = o.colour?.offset;
  const colour = g === undefined || f === undefined ? ""
    : `lutrgb=${["r", "g", "b"].map((c, i) => `${c}='clip(val*${g[i]!.toFixed(3)}+${f[i]!.toFixed(1)},0,255)'`).join(":")},`;
  // Each pop crossfaded over the 4 frames from it: frame n mixed with the 3 before, laid over
  // only those frames (tmix's own `enable` dropped two frames of the clip, measured).
  const mix = o.glitches.length === 0 ? ""
    : `split[o][t];[t]tmix=frames=4:weights='1 1 1 1'[m];[o][m]overlay=eof_action=pass:enable='${o.glitches.map((i) => `between(n,${i + 1},${i + 3})`).join("+")}',`;
  const slow = o.slow
    ? `,loop=loop=1:size=${period}:start=0,setpts=2*N/(${o.fps}*TB),minterpolate=fps=${o.fps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1,trim=end_frame=${2 * period},setpts=PTS-STARTPTS`
    : "";
  const head = headOf(o.frames) === 0 ? "" : `trim=start_frame=${headOf(o.frames)},setpts=PTS-STARTPTS,`;
  const graph = `[0:v]${head}${colour}${mix}deflicker=size=7:mode=am,split[a][b];[a]trim=start_frame=${seam},setpts=PTS-STARTPTS[main];` +
    `[b]trim=end_frame=${seam},setpts=PTS-STARTPTS[head];` +
    `[main][head]xfade=transition=fade:duration=${n4(seam / o.fps)}:offset=${n4((kept - 2 * seam) / o.fps)}${slow}[v]`;
  return ["-y", "-i", o.src, "-filter_complex", graph, "-map", "[v]", "-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", o.out];
}

/** The clip and the still as small rgb24 frames, for the detector and the colour match. */
export async function thumbs(ffmpeg: string, src: string, at: string, frames?: number): Promise<Uint8Array[]> {
  await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-i", src, ...(frames === undefined ? [] : ["-frames:v", String(frames)]),
    "-vf", "scale=64:64,format=rgb24", "-f", "rawvideo", at]);
  const bytes = new Uint8Array(await readFile(at));
  await rm(at, { force: true });
  const size = 64 * 64 * 3;
  return Array.from({ length: Math.floor(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
}

/**
 * Analyses the raw clip against its still, then writes the loop. Returns the pops it
 * softened, and the clip check's measures (`measureClip`).
 */
export async function makeLoop(ffmpeg: string, o: { raw: string; still: string; out: string; frames: number; fps: number; slow: boolean;
  signal?: AbortSignal | undefined }): Promise<{ durationMs: number; glitches: number[]; movingArea: number; drift: number; colourDrift: number }> {
  const all = await thumbs(ffmpeg, o.raw, `${o.out}.rgb`);
  const frames = all.slice(headOf(o.frames));
  const [still] = await thumbs(ffmpeg, o.still, `${o.out}.still.rgb`, 1);
  const pops = glitches(frameSteps(frames));
  const colour = still === undefined || frames.length === 0 ? undefined : colourMatch(frames, still);
  await runOrThrow(ffmpeg, ["-hide_banner", "-loglevel", "error",
    ...loopArgs({ src: o.raw, out: o.out, frames: o.frames, fps: o.fps, glitches: pops, colour, slow: o.slow })], o.signal === undefined ? {} : { signal: o.signal });
  return { durationMs: Math.round((loopFrames(o.frames, o.slow) / o.fps) * 1000), glitches: pops, ...measureClip(all) };
}
