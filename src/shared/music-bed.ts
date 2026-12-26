import { runOrThrow } from "@core/sidecar.ts";

/**
 * A music bed, as ffmpeg arguments.
 *
 * Pure argv and never spawns, like `ffmpeg.ts`: only `core/sidecar.ts` may
 * spawn, and keeping the shape of the music in a pure function means it can be
 * tested without making any.
 *
 * Built from oscillators rather than downloaded. A real track means a network
 * fetch, a licence to honour and a file in a repo whose charter is that
 * nothing leaves the laptop — and under a voice at -17 dB what a bed has to do
 * is hold a room tone, not carry a tune. Someone who wants a real track points
 * their style at one and this is not used.
 *
 * Each mood is two detuned sines and a filtered noise floor. The detune is
 * what stops it sounding like a test tone: two oscillators a few cents apart
 * beat slowly against each other, which is most of what a drone is.
 */
export interface BedOptions {
  readonly durationMs: number;
  readonly mood: string;
  readonly fadeMs: number;
  readonly outPath: string;
}

interface Mood {
  /** Root and its detuned partner, in hertz. Low: a bed lives under speech. */
  readonly a: number;
  readonly b: number;
  /** A fifth or a third above, quieter, for colour. */
  readonly c: number;
  /** Low-pass corner. Lower is warmer and further back. */
  readonly cutoff: number;
}

const MOODS: Record<string, Mood> = {
  // A minor-ish open fifth, soft and far back. The default for a documentary.
  calm: { a: 110, b: 110.6, c: 164.8, cutoff: 900 },
  // Closer, with a tritone-ish colour that does not resolve.
  tense: { a: 98, b: 98.9, c: 138.6, cutoff: 1400 },
  // Major third, brighter and nearer.
  warm: { a: 130.8, b: 131.5, c: 196, cutoff: 1600 },
};

const SAMPLE_RATE = 24_000;

/**
 * ffmpeg's `sine` source does NOT peak at full scale — it comes out at about
 * -18.1 dBFS, measured. Without making that up, `volume=-17dB` lands the bed
 * at -34 and it is inaudible under a voice: the first one built this way
 * measured -33.7 and the number in the code said -17.
 *
 * So the oscillators are scaled to put the mix near full scale (-7.6 LUFS), and
 * `SYNTH_TRIM_DB` brings that down to the loudness every bed's file has.
 */
const SINE_HEADROOM = 8;

/**
 * The loudness of every bed's FILE. The timeline's `gainDb` (-17) is applied once, in the
 * mix: -37 LUFS beside a voice that measures -24, before ducking. The file used to carry the
 * -17 as well, so the number on the timeline was only half of what was done.
 */
export const BED_LUFS = -20;
const SYNTH_TRIM_DB = -12.4;

export function bedArgs(opts: BedOptions): string[] {
  const seconds = Math.max(1, opts.durationMs / 1000);
  // An unknown word falls back rather than failing a render: a mood is a
  // description, and no film should die because nobody wrote "sepulchral".
  const mood = MOODS[opts.mood] ?? MOODS["calm"] as Mood;
  const fade = Math.min(opts.fadeMs / 1000, seconds / 3);

  const osc = (hz: number, gain: number, i: number): string =>
    `sine=frequency=${hz}:sample_rate=${SAMPLE_RATE}:duration=${seconds}[o${i}];` +
    `[o${i}]volume=${(gain * SINE_HEADROOM).toFixed(3)}[v${i}]`;

  const graph = [
    osc(mood.a, 0.5, 0),
    osc(mood.b, 0.5, 1),
    osc(mood.c, 0.22, 2),
    `[v0][v1][v2]amix=inputs=3:normalize=0[mix]`,
    // The filter is what turns three tones into a room. Without it this is a
    // test signal, and everyone can hear the difference.
    `[mix]lowpass=f=${mood.cutoff},highpass=f=60[toned]`,
    `[toned]afade=t=in:st=0:d=${fade.toFixed(2)},` +
      `afade=t=out:st=${(seconds - fade).toFixed(2)}:d=${fade.toFixed(2)}[faded]`,
    `[faded]volume=${SYNTH_TRIM_DB}dB[out]`,
  ].join(";");

  return [
    "-y", "-hide_banner", "-nostdin",
    "-f", "lavfi", "-i", `anullsrc=r=${SAMPLE_RATE}:cl=mono:d=${seconds}`,
    "-filter_complex", graph,
    "-map", "[out]", "-ac", "1", "-ar", String(SAMPLE_RATE),
    opts.outPath,
  ];
}

/**
 * What evens out a model's take. ACE-Step's swung 7-12 dB from second to second (p10-p90, six
 * moods), so parts vanished under the voice; this leaves 3-5 dB. `dynaudnorm` left 4-10.
 */
export const EVEN = "acompressor=threshold=0.03:ratio=4:attack=50:release=800";

/** Integrated loudness in LUFS, measured, after `through` when given. ebur128's floor is -70: silence. */
export async function loudnessOf(ffmpeg: string, path: string, opts: { through?: string; signal?: AbortSignal } = {}): Promise<number> {
  const { through, signal } = opts;
  const { stderr } = await runOrThrow(ffmpeg, ["-hide_banner", "-nostdin", "-nostats", "-i", path, "-af", `${through === undefined ? "" : `${through},`}ebur128=framelog=quiet`, "-f", "null", "-"],
    signal === undefined ? {} : { signal });
  const said = Number(/Integrated loudness:\s+I:\s+(\S+) LUFS/u.exec(stderr)?.[1]);
  return Number.isFinite(said) ? said : -70;
}

/** How long a take overlaps itself where it repeats. */
const LOOP_MS = 4000;

/**
 * A model's take made into the film's bed: repeated if it is short, cut to length, evened out,
 * faded, at the bed loudness. `takeLufs` is measured through `EVEN`.
 */
export function fitArgs(opts: { takePath: string; takeMs: number; takeLufs: number; durationMs: number; fadeMs: number; outPath: string }): string[] {
  const { takePath, takeMs, durationMs } = opts;
  const copies = takeMs >= durationMs ? 1 : Math.ceil((durationMs - LOOP_MS) / (takeMs - LOOP_MS));
  const loops = Array.from({ length: copies - 1 }, (_, i) =>
    `[${i === 0 ? "0" : `x${i}`}][${i + 1}]acrossfade=d=${LOOP_MS / 1000}[x${i + 1}];`).join("");
  const seconds = durationMs / 1000;
  const fade = Math.min(opts.fadeMs / 1000, seconds / 3);
  return [
    "-y", "-hide_banner", "-nostdin", ...Array.from({ length: copies }, () => ["-i", takePath]).flat(),
    "-filter_complex", `${loops}[${copies === 1 ? "0" : `x${copies - 1}`}]atrim=0:${seconds},${EVEN},` +
      `volume=${(BED_LUFS - opts.takeLufs).toFixed(2)}dB,afade=t=in:d=${fade.toFixed(2)},afade=t=out:st=${(seconds - fade).toFixed(2)}:d=${fade.toFixed(2)}[out]`,
    "-map", "[out]", "-ar", "48000", opts.outPath,
  ];
}
