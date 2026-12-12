import type { AudioTrack } from "@core/timeline.ts";
import type { AudioTrackV2 } from "@core/timeline-elements.ts";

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
/**
 * The final mix at -14 LUFS integrated, true peak -1.5 dBTP (quality plan 2, F3). The
 * volcano film measured -25.8 LUFS; a platform turns loud uploads down to about -14 but
 * does not turn quiet ones up. loudnorm works at 192 kHz, so the mix goes back to 48 kHz.
 * On digital silence it emits NaN and aac refuses the frame, so NaN becomes 0
 * (measured: +0.7 s on a 20-minute film).
 */
export const LOUDNESS = "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,aeval='if(isnan(val(ch)),0,val(ch))':c=same";

export function audioFilter(tracks: ReadonlyArray<AudioTrack | AudioTrackV2>): string | undefined {
  if (tracks.length === 0) return undefined;

  const chains = tracks.map((t, i) => {
    const ms = Math.max(0, Math.round(t.startMs));
    // Input 0 is the frame pipe, so audio inputs start at 1.
    const gain = t.gainDb === 0 ? "" : `,volume=${t.gainDb}dB`;
    return `[${i + 1}:a]${clipWindow(t)}adelay=${ms}|${ms}${gain}[d${i}]`;
  });

  const labels = tracks.map((_, i) => `[d${i}]`).join("");
  return `${chains.join(";")};${labels}amix=inputs=${tracks.length}:normalize=0,${LOUDNESS}[a]`;
}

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
  if (t.fadeInMs > 0) parts.push(`afade=t=in:st=0:d=${s(t.fadeInMs)}`);
  // A fade-out needs the clip's end, so the schema only allows one with an out-point.
  if (t.fadeOutMs > 0 && t.outMs !== undefined) {
    parts.push(`afade=t=out:st=${s(t.outMs - t.inMs - t.fadeOutMs)}:d=${s(t.fadeOutMs)}`);
  }
  return parts.map((p) => `${p},`).join("");
}
