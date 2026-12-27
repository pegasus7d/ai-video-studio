import { runOrThrow } from "@core/sidecar.ts";
import type { AudioTrack } from "@core/timeline.ts";
import type { AudioTrackV2 } from "@core/timeline-elements.ts";
import { mixdown } from "@shared/duck.ts";

/**
 * The timeline's audio tracks as one ffmpeg filtergraph.
 *
 * Each clip is delayed to where it belongs and then mixed. Without the delay,
 * `amix` starts every input at zero: the browser renderer's first working video
 * played all eight narration clips simultaneously under a thirty-seven second
 * film, and ended after seven seconds because `-shortest` took the shortest of
 * them.
 *
 * `normalize=0` because amix otherwise divides by the number of inputs — eight
 * narration clips that never overlap would each play at an eighth of their
 * volume, which sounds like a broken microphone rather than a mixing choice.
 *
 * Returns undefined when there is nothing to mix: an empty filtergraph is a
 * syntax error, not a no-op.
 */
type Tracks = ReadonlyArray<AudioTrack | AudioTrackV2>;

/** The tracks placed and summed, the bed ducked, unlevelled. Stereo here, so what is measured is what is heard. */
export function mixGraph(tracks: Tracks, firstInput: number): string {
  const chains = tracks.map((t, i) => {
    const ms = Math.max(0, Math.round(t.startMs));
    const gain = t.gainDb === 0 ? "" : `,volume=${t.gainDb}dB`;
    return `[${firstInput + i}:a]${clipWindow(t)}adelay=${ms}|${ms}${gain}[d${i}]`;
  });
  return `${chains.join(";")};${mixdown(tracks, tracks.map((_, i) => `[d${i}]`))},aformat=channel_layouts=stereo`;
}

/** Input 0 is the frame pipe, so audio inputs start at 1 unless the renderer says otherwise. */
export function audioFilter(tracks: Tracks, opts: { firstInput?: number; gainDb?: number } = {}): string | undefined {
  if (tracks.length === 0) return undefined;
  return `${mixGraph(tracks, opts.firstInput ?? 1)},${level(opts.gainDb ?? 0)}[a]`;
}

/**
 * The final mix at -14 LUFS integrated, true peak -1.5 dBTP (quality plan 2, F3): a platform
 * turns loud uploads down to about -14 but does not turn quiet ones up.
 *
 * Two passes: `mixGain` measures the whole mix, then ONE constant gain and a peak limiter.
 * Not loudnorm's `linear=true`: speech peaks 13-20 dB over its loudness, so a plain gain to
 * -14 would pass -1.5 dBTP, and there loudnorm silently goes back to riding the gain
 * (measured on three films, docs/experiments.md). Limited at 192 kHz, where the peaks
 * between samples show.
 */
export const TARGET_LUFS = -14;
const level = (gainDb: number): string =>
  `volume=${gainDb.toFixed(2)}dB,aresample=192000,alimiter=limit=-1.5dB:level=disabled:attack=5:release=50,aresample=48000`;

/** The gain that brings the mix to the target: one pass over the audio alone. */
export async function mixGain(ffmpeg: string, tracks: Tracks, paths: ReadonlyArray<string>, signal?: AbortSignal): Promise<number> {
  if (tracks.length === 0) return 0;
  const res = await runOrThrow(ffmpeg, [
    "-hide_banner", "-nostdin", "-nostats", ...paths.flatMap((p) => ["-i", p]),
    "-filter_complex", `${mixGraph(tracks, 0)},ebur128=framelog=quiet[a]`, "-map", "[a]", "-f", "null", "-",
  ], signal === undefined ? {} : { signal });
  return readLoudness(res.stderr);
}

/** ebur128's summary as the gain to the target: silence stays silence. */
export function readLoudness(log: string): number {
  const lufs = readLufs(log);
  return lufs === undefined ? 0 : TARGET_LUFS - lufs;
}

/** ebur128's summary in LUFS. Its floor is -70, which is silence: undefined. */
export function readLufs(log: string): number | undefined {
  const said = /Integrated loudness:\s+I:\s+(\S+) LUFS/u.exec(log)?.[1];
  if (said === undefined) throw new Error(`ffmpeg reported no loudness for the mix: ${log.slice(-300)}`);
  const lufs = Number(said);
  return Number.isFinite(lufs) && lufs > -70 ? lufs : undefined;
}

/** How loud one clip is, whole. */
export async function clipLoudness(ffmpeg: string, path: string, signal?: AbortSignal): Promise<number | undefined> {
  const res = await runOrThrow(ffmpeg, ["-hide_banner", "-nostdin", "-nostats", "-i", path, "-vn", "-af", "ebur128=framelog=quiet", "-f", "null", "-"],
    signal === undefined ? {} : { signal });
  return readLufs(res.stderr);
}

/** A quiet room turned up more than this is a loud hiss. */
const MAX_BOOST_DB = 10;
/** What brings a clip to the loudness of the others, before the mix. */
export const clipGain = (lufs: number | undefined): number =>
  (lufs === undefined ? 0 : Math.round(Math.min(MAX_BOOST_DB, TARGET_LUFS - lufs) * 10) / 10);

const s = (ms: number): string => String(ms / 1000);

/**
 * A v2 track's window of its asset (ADR 0017), cut and faded BEFORE the delay, so
 * fade times are in the clip's own clock. Empty for a v1 track — whose graph must
 * stay exactly what it was.
 */
function clipWindow(t: AudioTrack | AudioTrackV2): string {
  if (!("inMs" in t)) return "";
  const parts: string[] = [];
  if (t.inMs > 0 || t.outMs !== undefined) {
    parts.push(`atrim=start=${s(t.inMs)}${t.outMs === undefined ? "" : `:end=${s(t.outMs)}`}`, "asetpts=PTS-STARTPTS");
  }
  // Two clips fading over each other keep one loudness only on equal-power curves.
  const curve = t.role === "source" || t.role === "sfx" ? ":curve=qsin" : "";
  if (t.fadeInMs > 0) parts.push(`afade=t=in:st=0:d=${s(t.fadeInMs)}${curve}`);
  // A fade-out needs the clip's end, so the schema only allows one with an out-point.
  if (t.fadeOutMs > 0 && t.outMs !== undefined) {
    parts.push(`afade=t=out:st=${s(t.outMs - t.inMs - t.fadeOutMs)}:d=${s(t.fadeOutMs)}${curve}`);
  }
  return parts.map((p) => `${p},`).join("");
}
