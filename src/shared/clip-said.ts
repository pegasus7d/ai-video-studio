import type { ClipOpInput } from "@core/clip-ops.ts";
import type { Source, TimelineV2, Word } from "@core/timeline.ts";
import type { CaptionCue } from "@core/timeline-v1.ts";

/** Everything asked of the music so far, as one: the last word on each thing wins. Undefined: none is wanted. */
export const musicOf = (ops: ReadonlyArray<ClipOpInput>): Extract<ClipOpInput, { op: "music" }> | undefined =>
  ops.reduce<Extract<ClipOpInput, { op: "music" }> | undefined>((was, op) => op.op !== "music" ? was : op.on === false ? undefined : { ...was, ...op }, undefined);

/** The words heard in a film of clips, where each is heard in it: moved with its clip's SOUND, and gone where that is cut or muted. */
export function heardIn(t: TimelineV2, of: (s: Source) => boolean = () => true): Word[] {
  return t.audio.filter((a) => a.role === "source").flatMap((a) => {
    const source = t.sources?.[a.assetId];
    const middle = (w: Word) => (w.startMs + w.endMs) / 2;
    // A word is where most of it is.
    return (source === undefined || !of(source) ? [] : source.words ?? []).filter((w) => middle(w) >= a.inMs && middle(w) < (a.outMs ?? Infinity)).map((w) => {
      const at = (ms: number) => a.startMs + Math.max(a.inMs, Math.min(ms, a.outMs ?? ms)) - a.inMs;
      return { word: w.word, startMs: at(w.startMs), endMs: at(w.endMs) };
    });
  }).sort((a, b) => a.startMs - b.startMs);
}

/** A pause shorter than this is part of the sentence: the music would only pump. */
const BREATH_MS = 800;

/** Where somebody is speaking. */
export function spokenIn(t: TimelineV2): { startMs: number; endMs: number }[] {
  return heardIn(t).reduce<{ startMs: number; endMs: number }[]>((out, { startMs, endMs }) => {
    const last = out.at(-1);
    if (last === undefined || startMs - last.endMs > BREATH_MS) return [...out, { startMs, endMs }];
    last.endMs = Math.max(last.endMs, endMs);
    return out;
  }, []);
}

const bare = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** Whether a clip shows its own words: two or more that are read in its picture are also said in it. One may be a sign. */
function showsItsWords(s: Source): boolean {
  const said = new Set((s.words ?? []).map((w) => bare(w.word)));
  return new Set((s.measured?.written ?? []).map(bare).filter((w) => said.has(w))).size >= 2;
}

/** A caption for each word heard, one after the other, but none for a clip that already shows them. */
export function cuesOf(t: TimelineV2): CaptionCue[] {
  const words = heardIn(t, (s) => !showsItsWords(s));
  return words.map((w, i) => ({ text: w.word, startMs: w.startMs, endMs: Math.min(w.endMs, words[i + 1]?.startMs ?? Infinity, t.segments[0]!.durationMs) }))
    .filter((c) => c.endMs > c.startMs);
}

/** Why captions would write nothing on this film of clips. Undefined: they would. */
export const whyUncaptioned = (t: TimelineV2): string | undefined => cuesOf(t).length > 0 ? undefined
  : heardIn(t).length === 0 ? "Nobody speaks in these clips, so there is nothing to write."
  : "These clips already show their words in the picture, so I will not write them a second time on top.";
