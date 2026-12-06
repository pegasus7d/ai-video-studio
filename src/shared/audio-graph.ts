import type { AudioTrack } from "@core/timeline.ts";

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
export function audioFilter(tracks: ReadonlyArray<AudioTrack>): string | undefined {
  if (tracks.length === 0) return undefined;

  const chains = tracks.map((t, i) => {
    const ms = Math.max(0, Math.round(t.startMs));
    // Input 0 is the frame pipe, so audio inputs start at 1.
    const gain = t.gainDb === 0 ? "" : `,volume=${t.gainDb}dB`;
    return `[${i + 1}:a]adelay=${ms}|${ms}${gain}[d${i}]`;
  });

  const labels = tracks.map((_, i) => `[d${i}]`).join("");
  return `${chains.join(";")};${labels}amix=inputs=${tracks.length}:normalize=0[a]`;
}
