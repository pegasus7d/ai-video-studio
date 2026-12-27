import type { ClipOpInput } from "@core/clip-ops.ts";
import type { Source } from "@core/timeline.ts";
import { keptPieces, removalRanges, voicedSpans } from "@shared/clip-words.ts";

/**
 * The dead time at the ends of a clip: before anybody speaks and after, or, where nobody
 * does, while nothing moves and nothing is heard. H3 speaks 2 to 3.4 s in, wherever it is
 * asked to. Long pauses between words go with it, unless one end was named. Taken off only when
 * asked: a person may want the wait.
 */
/** A breath before a line and after it. */
const PAD_MS = 300;
/** Less than this is not worth a card. */
const WORTH_MS = 150;

/** The part of `inMs..outMs` worth keeping, in the source's own time. Undefined: nothing was measured. */
export function liveSpan(source: Source | undefined, inMs: number, outMs: number): { inMs: number; outMs: number } | undefined {
  const { speech, live } = source?.measured ?? {};
  const words = (source?.words ?? []).filter((w) => w.endMs > inMs && w.startMs < outMs);
  const [first, last] = [words[0], words.at(-1)];
  const pad = (from: number, to: number) => ({ inMs: Math.max(inMs, from - PAD_MS), outMs: Math.min(outMs, to + PAD_MS) });
  if (first !== undefined && last !== undefined) {
    const heard = source?.measured?.quiet === undefined ? [] : voicedSpans(words, source.measured.quiet);
    if (heard.length > 0) return pad(heard[0]![0], heard.at(-1)![1]);
    // The words say who spoke last; the sound says when, where the two meet: a transcript's edges are loose.
    const from = speech !== undefined && speech.startMs < first.endMs && speech.endMs > first.startMs ? speech.startMs : first.startMs;
    const to = speech !== undefined && speech.endMs > last.startMs && speech.startMs < last.endMs ? speech.endMs : last.endMs;
    return pad(from, to);
  }
  if (live === undefined || live.endMs <= inMs || live.startMs >= outMs) return undefined;
  return { inMs: Math.max(inMs, live.startMs), outMs: Math.min(outMs, live.endMs) };
}

const DEAD = /^(?:(?:please|can you|could you)\s+)?(?:trim|cut|remove|take|get\s+rid\s+of|drop|shorten|tighten)\s+(?:(?:out|off|away|up|down)\s+)?(?:(?:the|all|any|those|long|awkward)\s+)*(?:dead\s+(?:air|time|space|bits?|parts?|ends?|heads?|tails?)|pauses?|silences?)\b(.*)$/iu;
const WHERE = /\b(?:please|out|off|away|from|at|in|on|of|the|its?|both|each|every|all|clips?|videos?|films?|first|second|third|fourth|fifth|last|1|2|3|4|5|one|start|beginning|front|end|ends|head|tail|and|or|between|within|inside|words?|lines?|sentences?|pauses?|silences?|dead\s+air)\b/giu;

export interface LiveClip { readonly inMs: number; readonly durationMs: number; readonly rate: number; /** How long it plays over the clip before it. */ readonly overMs?: number; /** Whether a long pause between words is in it. */ readonly pauses?: boolean; readonly live?: { readonly inMs: number; readonly outMs: number } | undefined }

/** Whether a clause asks for it, and of which end. `rest` is what it says besides. */
export function deadAsked(clause: string): { start: boolean; end: boolean; inside: boolean; where: string; rest: string } | undefined {
  const where = DEAD.exec(clause)?.[1];
  if (where === undefined) return undefined;
  const start = /\b(?:start|beginning|front|head)\b/iu.test(where), end = /\b(?:end|ends|tail)\b/iu.test(where);
  return { start: start || !end, end: end || !start, inside: !start && !end, where, rest: where.replace(WHERE, " ") };
}

/** The trims that take it off. Undefined: some clip was never measured. */
export function deadOps(ids: ReadonlyArray<string>, spans: ReadonlyArray<LiveClip>, asked: { start: boolean; end: boolean; inside?: boolean }): ClipOpInput[] | undefined {
  if (spans.some((s) => s.live === undefined)) return undefined;
  return ids.flatMap((clip, i): ClipOpInput[] => {
    const { inMs, durationMs, rate, live, pauses } = spans[i]!;
    const outMs = inMs + Math.round(durationMs * rate);
    return [
      ...(asked.start && live!.inMs - inMs >= WORTH_MS ? [{ op: "trim" as const, clip, edge: "start" as const, toMs: live!.inMs }] : []),
      ...(asked.end && outMs - live!.outMs >= WORTH_MS ? [{ op: "trim" as const, clip, edge: "end" as const, toMs: live!.outMs }] : []),
      ...(asked.inside === true && pauses === true ? [{ op: "cut_words" as const, clip, remove: "silences" as const }] : []),
    ];
  });
}

/** Whether the clip has a long pause between two of its words in what is played of it. */
export function pausesIn(source: Source | undefined, inMs: number, outMs: number): boolean {
  const cuts = removalRanges(source?.words ?? [], "silences", source?.measured?.quiet);
  return cuts.ok && keptPieces(inMs, outMs, cuts.ranges, 1).length > 1;
}
