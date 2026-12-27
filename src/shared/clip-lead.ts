import type { TimelineV2 } from "@core/timeline.ts";
import { MIN_MS, refuse, type Clip } from "@shared/clip-film.ts";

/** A word is not cut into: this much of the sound before it, or after it, goes with it. */
const BREATH_MS = 60;

/**
 * J and L cuts (ADR 0046): a clip's sound starts `ms` before its picture, or runs on after
 * it. Counted from its first or last word when somebody speaks in it, so what is heard early
 * is the voice and not the wait before it; the picture gives way, the sound never moves
 * against it.
 */
export function leadIn(clips: ReadonlyArray<Clip>, c: Clip, ms: number, source: (assetId: string) => NonNullable<TimelineV2["sources"]>[string] | undefined): void {
  const early = ms > 0, by = Math.abs(ms);
  const i = clips.indexOf(c), other = clips[early ? i - 1 : i + 1];
  if (other === undefined) return refuse("no-such-clip", early ? `${c.id} is the first clip; there is no picture for its sound to start under.` : `${c.id} is the last clip; there is no picture for its sound to run on under.`);
  if (!c.keepAudio) return refuse("no-sound", `${c.id} is muted, so it has no sound to ${early ? "start early" : "run on"}.`);
  const spoken = (x: Clip) => {
    const { speech } = source(x.assetId)?.measured ?? {};
    const words = (source(x.assetId)?.words ?? []).filter((w) => w.endMs > x.inMs && w.startMs < x.outMs);
    const [first, last] = [words[0], words.at(-1)];
    if (first === undefined || last === undefined) return undefined;
    // The measured edge where it meets the word, as in `liveSpan`.
    return { from: speech !== undefined && speech.startMs < first.endMs && speech.endMs > first.startMs ? speech.startMs : first.startMs,
      to: speech !== undefined && speech.endMs > last.startMs && speech.startMs < last.endMs ? speech.endMs : last.endMs };
  };
  const said = spoken(c), beside = spoken(other);
  if (beside !== undefined && (early ? beside.to > other.outMs - by : beside.from < other.inMs + by)) {
    refuse("overlap", `${other.id} is speaking in the ${by} ms where ${c.id} would be heard over it.`);
  }
  if (early) Object.assign(c, { inMs: said === undefined ? Math.max(c.inMs, by) : Math.max(0, said.from - BREATH_MS) + by, leadMs: by });
  else Object.assign(c, { outMs: said === undefined ? Math.min(c.outMs, (source(c.assetId)?.durationMs ?? c.outMs) - by) : Math.min(source(c.assetId)?.durationMs ?? c.outMs, said.to + BREATH_MS) - by, tailMs: by });
  if (c.outMs - c.inMs < MIN_MS) refuse("too-short", `that would leave no picture of ${c.id}.`);
  Object.assign(other, early ? { tailMs: 0 } : { leadMs: 0 });
}

/**
 * A clip that now opens the film has no picture before it to be heard under, and one that ends
 * it none after: its own picture takes that sound back, or its first word is cut into.
 */
export function ownEnds(clips: ReadonlyArray<Clip>): void {
  const first = clips[0], last = clips.at(-1);
  if (first !== undefined && first.leadMs > 0) Object.assign(first, { inMs: first.inMs - first.leadMs, leadMs: 0 });
  if (last !== undefined && last.tailMs > 0) Object.assign(last, { outMs: last.outMs + last.tailMs, tailMs: 0 });
}
