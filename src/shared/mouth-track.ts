/**
 * Mouth openness from loudness: the lip-sync baseline (plan 07 §4.3).
 *
 * One level a frame, 0 (closed) to 3 (wide), from the RMS of the audio under that
 * frame relative to the clip's own loud speech, and closed wherever the `stt` word
 * timings say nobody is speaking — breath and room tone between words would
 * otherwise flap the jaw. Pure and free: no model, no subprocess. A real viseme
 * provider (Rhubarb) has to beat this on the `character` corpus to ship.
 *
 * Returned as change points, `[ms, level]`, first at 0: a 60 s narration is a few
 * hundred entries instead of eighteen hundred frames, and the renderer keys on them.
 */
export type MouthLevel = 0 | 1 | 2 | 3;
export type MouthKey = [ms: number, level: MouthLevel];

interface MouthInput {
  /** Mono samples in [-1, 1]. */
  readonly pcm: Float32Array;
  readonly sampleRate: number;
  readonly fps: number;
  /** Word timings in ms from the clip's start. Absent: loudness alone decides. */
  readonly words?: ReadonlyArray<{ startMs: number; endMs: number }>;
}

// ponytail: fixed dB steps under the clip's 95th-percentile frame; the calibration knob
// if a voice reads too shut or too slack. Kokoro narration was the reference.
const STEPS_DB = [-30, -14, -6] as const;
const SILENCE_RMS = 1e-4;

export function mouthTrack({ pcm, sampleRate, fps, words }: MouthInput): MouthKey[] {
  const frames = Math.max(1, Math.ceil((pcm.length / sampleRate) * fps));
  const rms = Array.from({ length: frames }, (_, k) => {
    const from = Math.floor((k / fps) * sampleRate);
    const to = Math.min(pcm.length, Math.floor(((k + 1) / fps) * sampleRate));
    let sum = 0;
    for (let i = from; i < to; i++) sum += pcm[i]! * pcm[i]!;
    return to > from ? Math.sqrt(sum / (to - from)) : 0;
  });
  const voiced = rms.filter((r) => r > SILENCE_RMS).sort((a, b) => a - b);
  const ref = voiced[Math.min(voiced.length - 1, Math.floor(voiced.length * 0.95))] ?? 0;

  const track: MouthKey[] = [];
  for (let k = 0; k < frames; k++) {
    const startMs = (k * 1000) / fps;
    const endMs = ((k + 1) * 1000) / fps;
    const speaking = words === undefined || words.some((w) => w.startMs < endMs && w.endMs > startMs);
    const r = rms[k]!;
    const db = r > SILENCE_RMS && ref > 0 ? 20 * Math.log10(r / ref) : -Infinity;
    const level = (speaking ? STEPS_DB.filter((s) => db >= s).length : 0) as MouthLevel;
    if (track.at(-1)?.[1] !== level) track.push([Math.round(startMs), level]);
  }
  return track;
}

/** The level held at `ms`. */
export function mouthAt(track: ReadonlyArray<MouthKey>, ms: number): MouthLevel {
  let level: MouthLevel = 0;
  for (const [at, l] of track) {
    if (at > ms) break;
    level = l;
  }
  return level;
}
