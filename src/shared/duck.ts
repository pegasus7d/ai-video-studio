/**
 * The bed steps back while someone speaks and comes back in the pauses (ADR 0035).
 *
 * The voice keys a compressor on the bed. Raw narration measures about -24 LUFS, so a
 * threshold of -34 dB at 2:1 takes roughly 6 dB off the bed under speech; the slow release
 * bridges the gaps between words, or the bed pumps.
 */
const DUCK = "sidechaincompress=threshold=0.02:ratio=2:attack=20:release=600";

/** Every placed track summed to one stream, with no output label: the caller levels it. */
export function mixdown(tracks: ReadonlyArray<{ readonly role: string }>, labels: ReadonlyArray<string>): string {
  const pick = (music: boolean): string[] => labels.filter((_, i) => (tracks[i]?.role === "music") === music);
  const amix = (ls: ReadonlyArray<string>): string => `${ls.join("")}amix=inputs=${ls.length}:normalize=0`;
  const [beds, rest] = [pick(true), pick(false)];
  if (beds.length === 0 || rest.length === 0) return amix(labels);
  // The key is padded: sidechaincompress stops at its shorter input, and the voice ends
  // before the film does. Stereo is stated, or the mono voice folds the bed to mono.
  return `${amix(rest)},aformat=channel_layouts=stereo,asplit=2[voice][key];[key]apad[keyed];` +
    `${amix(beds)}[bed];[bed][keyed]${DUCK}[ducked];${amix(["[voice]", "[ducked]"])}`;
}
