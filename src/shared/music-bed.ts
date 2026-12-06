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
  readonly gainDb: number;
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
 * So the oscillators are scaled to put the mix near full scale, and the final
 * `volume` then means what it says.
 */
const SINE_HEADROOM = 8;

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
    `[faded]volume=${opts.gainDb}dB[out]`,
  ].join(";");

  return [
    "-y", "-hide_banner", "-nostdin",
    "-f", "lavfi", "-i", `anullsrc=r=${SAMPLE_RATE}:cl=mono:d=${seconds}`,
    "-filter_complex", graph,
    "-map", "[out]", "-ac", "1", "-ar", String(SAMPLE_RATE),
    opts.outPath,
  ];
}
