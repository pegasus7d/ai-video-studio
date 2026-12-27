import { loudnessOf } from "@shared/music-bed.ts";
import { readMonoPcm } from "@shared/wav.ts";

/**
 * What a sound effect measures, and what is wrong with it: a model's take can be empty, end early, be distorted or
 * have the wrong number of things in it. The limits were set on 48 clips of six sounds (docs/experiments.md).
 */
export const CHECK_HZ = 44_100;

export interface SoundFacts {
  readonly durationMs: number;
  /** Where the last thing heard ends: a take can go silent before its time is up. */
  readonly heardMs: number;
  /** The loudest 20 ms, without what is under 200 Hz: a rumble is not a sound effect. */
  readonly loudestDb: number;
  /** How far the loudest 20 ms stands out of the usual ones. */
  readonly standsOutDb: number;
  /** Separate things heard: a step, a pop, a hoot. */
  readonly events: number;
  /** Places where the wave is cut flat. */
  readonly clipped: number;
}

const FRAME = Math.round(CHECK_HZ * 0.02);
const FLOOR_DB = -90;
const SILENT_DB = -60;
/** Two peaks nearer than this are one thing. */
const APART_FRAMES = 15;
/** An event is this near the loudest one, or it is background. */
const NEAR_DB = 18;
/** Between two events the sound falls by this. */
const DIP_DB = 8;

/** Loudness of each 20 ms, through a one-pole high-pass run twice at 200 Hz. */
function levels(pcm: Float32Array): number[] {
  const a = Math.exp((-2 * Math.PI * 200) / CHECK_HZ);
  const out: number[] = [];
  let [x1, y1, y2, z1, sum, n] = [0, 0, 0, 0, 0, 0];
  for (const x of pcm) {
    const y = a * (y1 + x - x1);
    const z = a * (z1 + y - y2);
    [x1, y1, y2, z1] = [x, y, y, z];
    sum += z * z;
    if (++n === FRAME) { out.push(Math.max(FLOOR_DB, 10 * Math.log10(sum / n + 1e-12))); [sum, n] = [0, 0]; }
  }
  return out;
}

function countEvents(db: readonly number[], loudest: number): number {
  let [events, low, last] = [0, FLOOR_DB, -APART_FRAMES];
  for (const [i, v] of db.entries()) {
    if (v >= loudest - NEAR_DB && v >= low + DIP_DB) {
      if (i - last >= APART_FRAMES) events++;
      [low, last] = [v, i];
    } else low = v >= low ? Math.max(low, v - DIP_DB) : v;
  }
  return events;
}

function countClipped(pcm: Float32Array): number {
  let [runs, run] = [0, 0];
  for (const x of pcm) {
    run = Math.abs(x) >= 0.999 ? run + 1 : 0;
    if (run === 3) runs++;
  }
  return runs;
}

export function measure(pcm: Float32Array): SoundFacts {
  const db = levels(pcm);
  const sorted = [...db].sort((a, b) => a - b);
  const loudest = sorted.at(-1) ?? FLOOR_DB;
  const usual = sorted[Math.floor(sorted.length / 2)] ?? FLOOR_DB;
  const heard = db.findLastIndex((v) => v > Math.max(SILENT_DB, loudest - 45));
  return {
    durationMs: Math.round((pcm.length / CHECK_HZ) * 1000), heardMs: Math.round((heard + 1) * 20),
    loudestDb: Math.round(loudest * 10) / 10, standsOutDb: Math.round((loudest - usual) * 10) / 10,
    events: countEvents(db, loudest), clipped: countClipped(pcm),
  };
}

/** The quietest real recording's loudest moment was -38 dB. */
const TOO_QUIET_DB = -48;
/** The flattest take with something in it stood out by 13 dB; plain wind by 4 to 19. */
const FLAT_DB = 10;
const MAX_CLIPPED = 5;
/** Up to here a count is exact. Past it, quick steps and pops run together: half as many again is let through. */
const COUNTED = 3;

/** Why a take is not the sound asked for, or undefined. `hits`: how many times it should be heard. */
export function soundProblem(f: SoundFacts, want: { loops: boolean; hits?: number | undefined }): string | undefined {
  if (f.loudestDb < TOO_QUIET_DB) return `it is empty (its loudest moment is ${f.loudestDb} dB)`;
  if (f.clipped > MAX_CLIPPED) return `it is distorted (cut flat in ${f.clipped} places)`;
  if (want.loops) return f.heardMs < f.durationMs * 0.6 ? `it stops after ${(f.heardMs / 1000).toFixed(1)} s of ${(f.durationMs / 1000).toFixed(1)}` : undefined;
  if (f.standsOutDb < FLAT_DB) return "nothing in it stands out: it is one steady noise";
  const { hits } = want;
  if (hits === undefined) return undefined;
  const spare = hits <= COUNTED ? 0 : Math.ceil(hits / 2);
  return Math.abs(f.events - hits) > spare ? `it is heard ${f.events} times, not ${hits}` : undefined;
}

/** A sound file, listened to: what `measure` says, and its loudness. Padded, because loudness is not told of under 0.4 s. */
export async function listen(ffmpeg: string, path: string, signal?: AbortSignal): Promise<SoundFacts & { lufs: number }> {
  const [pcm, lufs] = await Promise.all([
    readMonoPcm(ffmpeg, path, CHECK_HZ), loudnessOf(ffmpeg, path, { through: "apad=pad_dur=1", ...(signal === undefined ? {} : { signal }) }),
  ]);
  return { ...measure(pcm), lufs };
}
