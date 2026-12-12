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

/** Frames in one period of the loop: the seam folds the tail into the head; slow doubles it. */
export const loopFrames = (frames: number, slow: boolean) => (frames - seamOf(frames)) * (slow ? 2 : 1);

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
 * Per channel, the gain and offset taking frame 0's mean and spread to the still's (rgb24
 * bytes): the tiny decoder shifts colour, and the still is under the clip as its fallback.
 * Clamped to a gentle correction — a wrong one is worse than none.
 */
export function colourMatch(frame0: Uint8Array, still: Uint8Array): ColourMatch {
  const stats = (b: Uint8Array, c: number) => {
    const v = b.filter((_, i) => i % 3 === c);
    const mean = v.reduce((a, x) => a + x, 0) / Math.max(1, v.length);
    return { mean, sd: Math.sqrt(v.reduce((a, x) => a + (x - mean) ** 2, 0) / Math.max(1, v.length)) };
  };
  const per = [0, 1, 2].map((c) => {
    const [f, s] = [stats(frame0, c), stats(still, c)];
    const gain = f.sd < 1 ? 1 : Math.min(1.25, Math.max(0.8, s.sd / f.sd));
    return [Math.round(gain * 1000) / 1000, Math.round(Math.min(40, Math.max(-40, s.mean - gain * f.mean)) * 10) / 10] as const;
  });
  return { gain: [per[0]![0], per[1]![0], per[2]![0]], offset: [per[0]![1], per[1]![1], per[2]![1]] };
}

const n4 = (x: number) => x.toFixed(4);

/** ffmpeg argv: colour match, de-glitch, deflicker, the seam crossfade, and the optional 2x slow loop. */
export function loopArgs(o: { src: string; out: string; frames: number; fps: number; glitches: ReadonlyArray<number>;
  colour?: ColourMatch | undefined; slow: boolean }): string[] {
  const seam = seamOf(o.frames);
  const period = o.frames - seam;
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
  const graph = `[0:v]${colour}${mix}deflicker=size=7:mode=am,split[a][b];[a]trim=start_frame=${seam},setpts=PTS-STARTPTS[main];` +
    `[b]trim=end_frame=${seam},setpts=PTS-STARTPTS[head];` +
    `[main][head]xfade=transition=fade:duration=${n4(seam / o.fps)}:offset=${n4((o.frames - 2 * seam) / o.fps)}${slow}[v]`;
  return ["-y", "-i", o.src, "-filter_complex", graph, "-map", "[v]", "-an", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", o.out];
}

/** The clip and the still as small rgb24 frames, for the detector and the colour match. */
async function thumbs(ffmpeg: string, src: string, at: string, frames?: number): Promise<Uint8Array[]> {
  await runOrThrow(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-i", src, ...(frames === undefined ? [] : ["-frames:v", String(frames)]),
    "-vf", "scale=64:64,format=rgb24", "-f", "rawvideo", at]);
  const bytes = new Uint8Array(await readFile(at));
  await rm(at, { force: true });
  const size = 64 * 64 * 3;
  return Array.from({ length: Math.floor(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
}

/** Analyses the raw clip against its still, then writes the loop. Returns the pops it softened. */
export async function makeLoop(ffmpeg: string, o: { raw: string; still: string; out: string; frames: number; fps: number; slow: boolean;
  signal?: AbortSignal | undefined }): Promise<{ durationMs: number; glitches: number[] }> {
  const frames = await thumbs(ffmpeg, o.raw, `${o.out}.rgb`);
  const [still] = await thumbs(ffmpeg, o.still, `${o.out}.still.rgb`, 1);
  const pops = glitches(frameSteps(frames));
  const colour = still === undefined || frames[0] === undefined ? undefined : colourMatch(frames[0], still);
  await runOrThrow(ffmpeg, ["-hide_banner", "-loglevel", "error",
    ...loopArgs({ src: o.raw, out: o.out, frames: o.frames, fps: o.fps, glitches: pops, colour, slow: o.slow })], o.signal === undefined ? {} : { signal: o.signal });
  return { durationMs: Math.round((loopFrames(o.frames, o.slow) / o.fps) * 1000), glitches: pops };
}
