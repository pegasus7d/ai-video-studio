// A title card that is spoken (ADR 0052): how long it lasts, when the episode's name appears, and its sound.

const FPS = 30;
/** After the line's last sound, before the card goes to black. */
const AFTER_S = 0.5;
/** A pause shorter than this is a breath inside a phrase, not the gap before the name. */
const PAUSE_S = 0.15;

export interface Pause { readonly start: number; readonly end: number }

/** Where the line is silent, from ffmpeg (`silencedetect`); a silence that runs to the end of the file is closed there. */
export function pausesOf(ffmpeg: string, line: string): { seconds: number; pauses: Pause[] } {
  const log = Bun.spawnSync([ffmpeg, "-hide_banner", "-nostats", "-i", line, "-af", `silencedetect=noise=-35dB:d=${PAUSE_S}`, "-f", "null", "-"]).stderr.toString();
  const length = /Duration: (\d+):(\d+):([\d.]+)/u.exec(log);
  if (length === null) throw new Error(`${line} is not a sound ffmpeg can read`);
  const seconds = Number(length[1]) * 3600 + Number(length[2]) * 60 + Number(length[3]);
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/gu)].map((m) => Number(m[1]));
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/gu)].map((m) => Number(m[1]));
  return { seconds, pauses: starts.map((start, i) => ({ start, end: ends[i] ?? seconds })) };
}

/**
 * The card lasts as long as the line and half a second more, in whole frames. The name appears where the line says
 * it: `at` when given, else after the longest pause inside the line ("आज की कहानी… | आधी रात का वचन!").
 * ponytail: the longest pause is a guess, right for a line of two phrases. Give `--name-at` when it is wrong;
 * word times from the speech-to-text stage would be the real answer.
 */
export function cardTiming(lineSeconds: number, pauses: ReadonlyArray<Pause>, at?: number): { seconds: number; titleAt: number } {
  const seconds = Math.ceil((lineSeconds + AFTER_S) * FPS - 1e-6) / FPS;
  if (at !== undefined) {
    if (!(at >= 0 && at < lineSeconds)) throw new Error(`--name-at ${at}: the line is ${lineSeconds.toFixed(2)} s long`);
    return { seconds, titleAt: at };
  }
  // Not the silence the file starts with, and not the one it ends with or a laugh after the name.
  const inside = pauses.filter((p) => p.start > 0.2 && p.end < lineSeconds * 0.8);
  const gap = inside.reduce<Pause | undefined>((best, p) => (best === undefined || p.end - p.start > best.end - best.start ? p : best), undefined);
  return { seconds, titleAt: Math.round((gap?.end ?? lineSeconds * 0.35) * 100) / 100 };
}

/**
 * The card's sound, as ffmpeg's filtergraph ending in `[a]`: the line (input `line`) brought to -16 LUFS by one gain,
 * over a soft bed of the theme (input `music`, from `musicFrom` s) that fades in and goes out with the picture.
 */
export function soundGraph(o: { line: number; music?: number; musicFrom?: number; lineLufs: number; seconds: number }): string {
  const voice = `[${o.line}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${(-16 - o.lineLufs).toFixed(2)}dB,apad=whole_dur=${o.seconds}[voice]`;
  const end = `alimiter=limit=0.79:level=false:attack=2:release=60,atrim=0:${o.seconds}[a]`;   // 0.79 = -2 dB
  if (o.music === undefined) return `${voice};[voice]${end}`;
  const fade = (o.seconds - 0.9).toFixed(2);
  return `${voice};[${o.music}:a]atrim=start=${o.musicFrom ?? 0},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,` +
    `volume=-14dB,afade=t=in:d=0.4,afade=t=out:st=${fade}:d=0.85,apad=whole_dur=${o.seconds}[bed];` +
    `[voice][bed]amix=inputs=2:normalize=0:duration=longest,${end}`;
}

/** How loud a sound is over its whole length, in LUFS. */
export function lufsOf(ffmpeg: string, path: string): number {
  const log = Bun.spawnSync([ffmpeg, "-hide_banner", "-nostats", "-i", path, "-map", "0:a", "-af", "ebur128", "-f", "null", "-"]).stderr.toString();
  const at = log.lastIndexOf("Summary:");
  const found = at < 0 ? null : /I:\s+(-?[\d.]+) LUFS/u.exec(log.slice(at));
  if (found === null) throw new Error(`${path}: no loudness could be measured`);
  return Number(found[1]);
}
