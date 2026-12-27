/**
 * The bed, and the sound effects, step back while someone speaks and comes back in the pauses (ADR 0035).
 *
 * The voice keys a compressor on the bed. Raw narration measures about -24 LUFS, so a
 * threshold of -34 dB at 2:1 takes roughly 6 dB off the bed under speech; the slow release
 * bridges the gaps between words, or the bed pumps.
 */
const DUCK = "sidechaincompress=threshold=0.02:ratio=2:attack=20:release=600";

/**
 * The same 6 dB where the words are known to be (clips, which are loud with other things too: a
 * splash must not push the music down). Down in 0.15 s, back in 0.5 s.
 */
const duckAt = (spans: ReadonlyArray<Span>): string => spans.length === 0 ? "" :
  `,volume='pow(10,-0.3*min(1,${spans.map((s) => `clip(min((t-${s.startMs / 1000})/0.15+1,(${s.endMs / 1000}-t)/0.5+1),0,1)`).join("+")}))':eval=frame`;
interface Span { readonly startMs: number; readonly endMs: number }

/** Every placed track summed to one stream, with no output label: the caller levels it. */
export function mixdown(tracks: ReadonlyArray<{ readonly role: string; readonly duck?: ReadonlyArray<Span> | undefined }>, labels: ReadonlyArray<string>): string {
  const steps = (role: string | undefined): boolean => role === "music" || role === "sfx"; // a sound effect steps back like the bed (ADR 0055)
  const pick = (back: boolean): string[] => labels.filter((_, i) => steps(tracks[i]?.role) === back);
  const amix = (ls: ReadonlyArray<string>): string => `${ls.join("")}amix=inputs=${ls.length}:normalize=0`;
  const [beds, rest] = [pick(true), pick(false)];
  if (beds.length === 0 || rest.length === 0) return amix(labels);
  const known = tracks.find((t) => t.role === "music")?.duck;
  if (known !== undefined) {
    return `${amix(rest)},aformat=channel_layouts=stereo[voice];${amix(beds)}${duckAt(known)}[ducked];${amix(["[voice]", "[ducked]"])}`;
  }
  // The key is padded: sidechaincompress stops at its shorter input, and the voice ends
  // before the film does. Stereo is stated, or the mono voice folds the bed to mono.
  return `${amix(rest)},aformat=channel_layouts=stereo,asplit=2[voice][key];[key]apad[keyed];` +
    `${amix(beds)}[bed];[bed][keyed]${DUCK}[ducked];${amix(["[voice]", "[ducked]"])}`;
}
