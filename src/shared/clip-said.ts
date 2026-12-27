import type { ClipOpInput } from "@core/clip-ops.ts";
import type { TimelineV2, Word } from "@core/timeline.ts";

/** Everything asked of the music so far, as one: the last word on each thing wins. Undefined: none is wanted. */
export const musicOf = (ops: ReadonlyArray<ClipOpInput>): Extract<ClipOpInput, { op: "music" }> | undefined =>
  ops.reduce<Extract<ClipOpInput, { op: "music" }> | undefined>((was, op) => op.op !== "music" ? was : op.on === false ? undefined : { ...was, ...op }, undefined);

/** The words heard in a film of clips, where each is heard in it: moved with its clip's SOUND, and gone where that is cut or muted. */
export function heardIn(t: TimelineV2): Word[] {
  return t.audio.filter((a) => a.role === "source").flatMap((a) =>
    (t.sources?.[a.assetId]?.words ?? []).filter((w) => w.startMs >= a.inMs && w.startMs < (a.outMs ?? Infinity)).map((w) => {
      const at = (ms: number) => a.startMs + Math.min(ms, a.outMs ?? ms) - a.inMs;
      return { word: w.word, startMs: at(w.startMs), endMs: at(w.endMs) };
    })).sort((a, b) => a.startMs - b.startMs);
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
