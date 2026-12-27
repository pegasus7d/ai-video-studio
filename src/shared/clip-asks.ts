import type { ClipOpInput } from "@core/clip-ops.ts";
import { clipsIn } from "@shared/clip-names.ts";
import type { LiveClip } from "@shared/dead-time.ts";

/** What a clause asks of one clip, or of the film's length: read without a model (`clip-intent.ts`). */
export const LENGTH = /\b(\d+(?:\.\d+)?)[\s-]*(ms|milliseconds?|s|secs?|seconds?)\b/iu;

/** How long each clip plays, from where in its source, and which part of that is alive. */
export type ClipSpan = LiveClip;
const WHOLE = /^(?:please\s+)?(?:trim|cut|shorten)\s+(?:(?:it|this|the\s+(?:film|video|whole\s+thing))\s+)?(?:down\s+)?to\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)$/iu;

/** The film stopped at a time: the clip playing then ends there, the ones after it go. Undefined: not asked, or lengths unknown. */
export function wholeTo(clause: string, ids: ReadonlyArray<string>, spans: ReadonlyArray<ClipSpan> | undefined): ClipOpInput[] | undefined {
  const m = WHOLE.exec(clause);
  if (m === null || spans === undefined || Number(m[1]) === 0) return undefined;
  return stopAt(Math.round(Number(m[1]) * 1000), ids, spans);
}

/** Clips that play one after the other, stopped `left` ms in. */
function stopAt(left: number, ids: ReadonlyArray<string>, spans: ReadonlyArray<ClipSpan>): ClipOpInput[] {
  return ids.flatMap((clip, i): ClipOpInput[] => {
    const { inMs, durationMs, rate } = spans[i]!;
    const plays = left;
    left += (spans[i + 1]?.overMs ?? 0) - durationMs;
    // Under 100 ms is a flash, not a clip (`clip-apply.ts`).
    if (i > 0 && plays < 100) return [{ op: "delete", clip }];
    return durationMs <= plays ? [] : [{ op: "trim", clip, edge: "end", toMs: inMs + Math.round(Math.max(100, plays) * rate) }];
  });
}

const ONE = /^(?:please\s+)?(?:trim|cut|shorten)\s+(.+?)\s+(?:down\s+)?to\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)$/iu;

/** One clip cut to a length. Undefined: not asked, not clear which clip, or it is not that long. */
export function oneTo(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>, spans: ReadonlyArray<ClipSpan> | undefined): ClipOpInput[] | undefined {
  const m = ONE.exec(clause);
  if (m === null || spans === undefined) return undefined;
  const [pieces, ...others] = clipsIn(m[1]!, ids, words);
  const ms = Math.round(Number(m[2]) * 1000);
  if (pieces === undefined || others.length > 0 || ms < 100) return undefined;
  const of = pieces.map((id) => spans[ids.indexOf(id)]!);
  const plays = of.reduce((n, p, i) => n + p.durationMs - (i === 0 ? 0 : p.overMs ?? 0), 0);
  return ms > plays ? undefined : stopAt(ms, pieces, of);
}

const EARLY = /^(?:please\s+)?(?:(?:let\s+(?:me|us)|i\s+want\s+to)\s+)?(?:hear\s+(.+?)\s+before\s+(?:(?:we|i|you)\s+)?see(?:ing)?\s+(?:it|him|her|them|\S+)|start\s+(?:the\s+(?:sound|voice)\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+(?:sound|voice))\s+early)$/iu;
/** "let Pim's voice start just before the cut": the same J cut, said by where it falls. */
const BEFORE_CUT = /^(?:please\s+)?(?:(?:let|have|make)\s+)?(?:start\s+)?(?:the\s+(?:sound|voice|audio)\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+(?:sound|voice|audio|line|words))\s+(?:(?:to\s+)?(?:starts?|begins?|comes?\s+in|(?:is|be)\s+heard)\s+)?(?:(?:just|slightly|right|a\s+(?:bit|little|moment))\s+)?(?:before|ahead\s+of)\s+(?:the\s+)?(?:picture\s+)?(?:cuts?|picture)$/iu;
const LATE = /^(?:please\s+)?(?:let|keep|make)\s+(?:the\s+sound\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+sound)\s+(?:run(?:ning)?|carry(?:ing)?|go(?:ing)?|play(?:ing)?)(?:\s+on)?\s+(?:in)?to\s+the\s+next(?:\s+(?:clip|one|shot))?$/iu;
/** Long enough to notice, short enough to stay under one glance. */
const LEAD_MS = 250;

/** A clip heard before it is seen, or into the next. Undefined: not asked, or not clear of which clip. */
export function leadOf(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>): ClipOpInput[] | undefined {
  const length = LENGTH.exec(clause);
  const said = clause.replace(length === null ? "" : new RegExp(String.raw`(?:\b(?:by|for)\s+)?${length[0].replaceAll(".", String.raw`\.`)}`, "u"), " ").replace(/\s+/gu, " ").trim();
  const [early, late] = [EARLY.exec(said) ?? BEFORE_CUT.exec(said), LATE.exec(said)];
  const whose = (early ?? late)?.slice(1).find((x) => x !== undefined);
  if (whose === undefined) return undefined;
  const [pieces, ...others] = clipsIn(whose, ids, words);
  if (pieces === undefined || others.length > 0) return undefined;
  const ms = length === null ? LEAD_MS : Math.min(1000, Math.max(40, Math.round(Number(length[1]) * (/^m/iu.test(length[2] ?? "") ? 1 : 1000))));
  return [early === null ? { op: "lead", clip: pieces.at(-1)!, ms: -ms } : { op: "lead", clip: pieces[0]!, ms }];
}

const MOVE = /^(?:please\s+)?(?:put|move|play|bring)\s+(.+?)\s+(?:(first|last)|(?:to|at)\s+the\s+(?:(?:very\s+)?(start|beginning|front)|(?:very\s+)?end))$/iu;

/** One clip put first or last. Undefined: not asked, or not clear which. */
export function moveOf(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>): ClipOpInput[] | undefined {
  const m = MOVE.exec(clause);
  if (m === null) return undefined;
  const [pieces, ...others] = clipsIn(m[1]!, ids, words);
  if (pieces === undefined || others.length > 0) return undefined;
  const front = m[2]?.toLowerCase() === "first" || m[3] !== undefined;
  return pieces.map((clip, i) => ({ op: "move" as const, clip, after: pieces[i - 1] ?? (front ? "start" : ids.at(-1)!) }));
}
