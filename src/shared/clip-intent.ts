import { MUSIC_MOODS, type ClipOpInput } from "@core/clip-ops.ts";
import { deadAsked, deadOps, type LiveClip } from "@shared/dead-time.ts";
import { clipsNamed } from "@shared/preserve-set.ts";

/**
 * What a sentence about supplied clips asks for, where no model is needed: a transition at
 * every join, background music, and the order to play them in.
 *
 * Read clause by clause, and a clause counts only when EVERY word of it is understood.
 * Anything else comes back in `rest`, untouched, for the cutter: a wrong hand-over costs
 * one question, a dropped instruction costs a render.
 */
export interface ClipWords { readonly ops: ClipOpInput[]; readonly rest: string; /** Understood, and there is nothing to do: why. */ readonly nothing?: string }

const CLAUSE = /[,;:!?\n]+|\.(?!\d)|\b(?:and\s+)?then\b|\band\s+(?=(?:add|cut|delete|end|give|have|hear|keep|let|make|mute|play|put|remove|show|slow|speed|split|start|trim|turn|use)\b)/iu;

const KINDS = [
  [/\bcross[\s-]?fad(?:e|es|ing)\b|\bdissolves?\b|\bfad(?:e|es|ing)\b(?!\s+(?:in|out|to)\b)/iu, "crossfade"],
  [/\bdip(?:s|ping)?(?:\s+to\s+black)?\b|\bfade\s+to\s+black\b/iu, "dip"],
  [/\b(?:push|slide)\s+transitions?\b/iu, "push"],
  [/\bblur\s+transitions?\b/iu, "blurSwap"],
] as const;
const LENGTH = /\b(\d+(?:\.\d+)?)[\s-]*(ms|milliseconds?|s|secs?|seconds?)\b/iu;

const known = (words: string): RegExp => new RegExp(String.raw`\b(?:${words})\b`, "giu");
/** Words of a request to join: they carry no instruction of their own. */
const JOIN = known("please|can|could|you|i|want|would|like|to|join|combine|merge|stitch|concatenate|make|create|build|edit|turn|put|" +
  "these|those|this|them|it|the|my|both|all|two|three|four|five|2|3|4|5|a|an|one|single|new|clips?|videos?|reels?|shorts?|films?|footage|" +
  "together|into|in|from|of|as|with|and|use|using|" +
  "vertical|portrait|landscape|horizontal|widescreen|9\\s*[:x×]\\s*16|16\\s*[:x×]\\s*9|format|youtube|instagram|tiktok|story|conversation|dialogue");
const FADE = known("short|quick|long|slow|smooth|simple|nice|between|each|every|transitions?|for|join|add|clip");
const ORDER = known("first|second|last|next|start|begin|end|order|clip|line|part|question|reply|answer|response");

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/gu, "");

/** The words of each file name that only it has: `clip1-juno.mp4` beside `clip2-spiderman.mp4` is "juno". */
function wordsOf(names: ReadonlyArray<string>): string[][] {
  const split = names.map((n) => [...new Set(n.replace(/\.[^.]+$/u, "").toLowerCase().split(/[^\p{L}\p{N}]+/u))]
    .filter((w) => w.length >= 3 && !/^(?:clip|video|final|film|reel|short)?\d*$/u.test(w)));
  return split.map((ws, i) => ws.filter((w) => !split.some((o, j) => j !== i && o.includes(w))));
}

/** Where a clause names each file, by its own words, hyphens and spaces ignored ("Spider-Man"). -1 where it does not. */
const placesIn = (clause: string, words: ReadonlyArray<ReadonlyArray<string>>): number[] => words.map((ws) => {
  const at = ws.map((w) => squash(clause).indexOf(w)).filter((i) => i >= 0);
  return at.length === 0 ? -1 : Math.min(...at);
});

/** A clause with the names of the files it mentions taken out. */
const withoutNames = (clause: string, words: ReadonlyArray<ReadonlyArray<string>>): string =>
  words.flat().reduce((s, w) => s.replace(new RegExp([...w].join(String.raw`[\s_-]*`) + "(?:['’]s\\b)?", "giu"), " "), clause);

const clauses = (said: string): string[] => said.split(CLAUSE).map((c) => (c ?? "").trim()).filter((c) => c !== "");
const nothingIn = (s: string): boolean => !/[\p{L}\p{N}]/u.test(s);

function transitionIn(clause: string, into: ReadonlyArray<string>): { ops: ClipOpInput[]; left: string } | undefined {
  const [match, kind] = KINDS.map(([re, k]) => [re.exec(clause)?.[0], k] as const).find(([m]) => m !== undefined) ?? [];
  if (match === undefined || kind === undefined) return undefined;
  const length = LENGTH.exec(clause);
  const asked = length === null ? (/\b(?:short|quick)\b/iu.test(clause) ? 300 : /\b(?:long|slow)\b/iu.test(clause) ? 1000 : 500)
    : Number(length[1]) * (/^m/iu.test(length[2] ?? "") ? 1 : 1000);
  const ms = Math.round(Math.min(1500, Math.max(80, asked)));
  return { ops: into.map((id) => ({ op: "transition" as const, into: id, kind, ms })), left: clause.replace(match, " ").replace(length?.[0] ?? "", " ").replace(FADE, " ") };
}

const MUSIC = /\b(?:music|soundtrack)\b/iu;
const OFF = /\b(?:no|without|remove|delete|stop|drop|off)\b/iu;
const QUIET = /\b(?:quiet(?:er|ly)?|soft(?:er|ly)?|low(?:er)?|down|gentl[ey]|subtl[ey])\b/iu;
const LOUD = /\b(?:loud(?:er|ly)?|up)\b/iu;
const MOOD = new RegExp(String.raw`\b(${MUSIC_MOODS.join("|")})\b`, "iu");
/** Without one of these it is a word about something else: "join these music videos". */
const WANTED = /\b(?:add|with|some|put|play|background|on|up)\b/iu;
const SOUND = known("add|some|put|play|background|under|behind|quiet(?:er|ly)?|soft(?:er|ly)?|low(?:er)?|gentl[ey]|subtl[ey]|loud(?:er|ly)?|up|down|on|off|no|without|remove|delete|stop|drop|music|soundtrack");

/** Music under the film. Never a clip's own: a clause that names a clip is not about the bed. */
function musicIn(clause: string, left: string): { ops: ClipOpInput[]; left: string } | undefined {
  const off = OFF.test(clause), quiet = QUIET.test(clause), loud = LOUD.test(clause);
  if (!MUSIC.test(clause) || !(off || quiet || loud || WANTED.test(clause) || MOOD.test(clause))) return undefined;
  const mood = MOOD.exec(clause)?.[1]?.toLowerCase() as (typeof MUSIC_MOODS)[number] | undefined;
  return {
    ops: [off ? { op: "music", on: false } : { op: "music", on: true, ...(quiet ? { gainDb: -6 } : loud ? { gainDb: 6 } : {}), ...(mood === undefined ? {} : { mood }) }],
    left: left.replace(SOUND, " ").replace(MOOD, " "),
  };
}

/** How long each clip plays, from where in its source, and which part of that is alive. */
export type ClipSpan = LiveClip;
const WHOLE = /^(?:please\s+)?(?:trim|cut|shorten)\s+(?:(?:it|this|the\s+(?:film|video|whole\s+thing))\s+)?(?:down\s+)?to\s+(\d+(?:\.\d+)?)\s*(?:s|secs?|seconds?)$/iu;

/** The film stopped at a time: the clip playing then ends there, the ones after it go. Undefined: not asked, or lengths unknown. */
function wholeTo(clause: string, ids: ReadonlyArray<string>, spans: ReadonlyArray<ClipSpan> | undefined): ClipOpInput[] | undefined {
  const m = WHOLE.exec(clause);
  if (m === null || spans === undefined || Number(m[1]) === 0) return undefined;
  let left = Math.round(Number(m[1]) * 1000);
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
function oneTo(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>, spans: ReadonlyArray<ClipSpan> | undefined): ClipOpInput[] | undefined {
  const m = ONE.exec(clause);
  if (m === null || spans === undefined) return undefined;
  const named = placesIn(m[1]!, words).flatMap((at, i) => (at < 0 ? [] : [ids[i]!]));
  const [clip, ...others] = new Set([...named, ...clipsNamed(m[1]!, ids)]);
  const span = clip === undefined ? undefined : spans[ids.indexOf(clip)];
  const ms = Math.round(Number(m[2]) * 1000);
  if (clip === undefined || others.length > 0 || span === undefined || ms < 100 || ms > span.durationMs) return undefined;
  return [{ op: "trim", clip, edge: "end", toMs: span.inMs + Math.round(ms * span.rate) }];
}

const EARLY = /^(?:please\s+)?(?:(?:let\s+(?:me|us)|i\s+want\s+to)\s+)?(?:hear\s+(.+?)\s+before\s+(?:(?:we|i|you)\s+)?see(?:ing)?\s+(?:it|him|her|them|\S+)|start\s+(?:the\s+(?:sound|voice)\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+(?:sound|voice))\s+early)$/iu;
/** "let Pim's voice start just before the cut": the same J cut, said by where it falls. */
const BEFORE_CUT = /^(?:please\s+)?(?:(?:let|have|make)\s+)?(?:start\s+)?(?:the\s+(?:sound|voice|audio)\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+(?:sound|voice|audio|line|words))\s+(?:(?:to\s+)?(?:starts?|begins?|comes?\s+in|(?:is|be)\s+heard)\s+)?(?:(?:just|slightly|right|a\s+(?:bit|little|moment))\s+)?(?:before|ahead\s+of)\s+(?:the\s+)?(?:picture\s+)?(?:cuts?|picture)$/iu;
const LATE = /^(?:please\s+)?(?:let|keep|make)\s+(?:the\s+sound\s+of\s+(.+?)|(.+?)(?:['’]s)?\s+sound)\s+(?:run(?:ning)?|carry(?:ing)?|go(?:ing)?|play(?:ing)?)(?:\s+on)?\s+(?:in)?to\s+the\s+next(?:\s+(?:clip|one|shot))?$/iu;
/** Long enough to notice, short enough to stay under one glance. */
const LEAD_MS = 250;

/** A clip heard before it is seen, or into the next. Undefined: not asked, or not clear of which clip. */
function leadOf(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>): ClipOpInput[] | undefined {
  const length = LENGTH.exec(clause);
  const said = clause.replace(length === null ? "" : new RegExp(String.raw`(?:\b(?:by|for)\s+)?${length[0].replaceAll(".", String.raw`\.`)}`, "u"), " ").replace(/\s+/gu, " ").trim();
  const [early, late] = [EARLY.exec(said) ?? BEFORE_CUT.exec(said), LATE.exec(said)];
  const whose = (early ?? late)?.slice(1).find((x) => x !== undefined);
  if (whose === undefined) return undefined;
  const [clip, ...others] = new Set([...placesIn(whose, words).flatMap((at, i) => (at < 0 ? [] : [ids[i]!])), ...clipsNamed(whose, ids)]);
  if (clip === undefined || others.length > 0) return undefined;
  const ms = length === null ? LEAD_MS : Math.min(1000, Math.max(40, Math.round(Number(length[1]) * (/^m/iu.test(length[2] ?? "") ? 1 : 1000))));
  return [{ op: "lead", clip, ms: early === null ? -ms : ms }];
}

const MOVE = /^(?:please\s+)?(?:put|move|play|bring)\s+(.+?)\s+(?:(first|last)|(?:to|at)\s+the\s+(?:(?:very\s+)?(start|beginning|front)|(?:very\s+)?end))$/iu;

/** One clip put first or last. Undefined: not asked, or not clear which. */
function moveOf(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>): ClipOpInput[] | undefined {
  const m = MOVE.exec(clause);
  if (m === null) return undefined;
  const [clip, ...others] = new Set([...placesIn(m[1]!, words).flatMap((at, i) => (at < 0 ? [] : [ids[i]!])), ...clipsNamed(m[1]!, ids)]);
  if (clip === undefined || others.length > 0) return undefined;
  const front = m[2]?.toLowerCase() === "first" || m[3] !== undefined;
  return [{ op: "move", clip, after: front ? "start" : ids.at(-1)! }];
}

/** The dead time off the clips a clause names, or off all of them. Undefined: not asked, or not measured. */
function deadIn(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>, spans: ReadonlyArray<ClipSpan> | undefined): ClipOpInput[] | undefined {
  const asked = deadAsked(withoutNames(clause, words));
  if (asked === undefined || spans === undefined || !nothingIn(asked.rest)) return undefined;
  const named = new Set([...placesIn(clause, words).flatMap((at, i) => (at < 0 ? [] : [ids[i]!])), ...clipsNamed(asked.where, ids)]);
  const of = ids.filter((id) => named.size === 0 || named.has(id));
  return deadOps(of, of.map((id) => spans[ids.indexOf(id)]!), asked);
}

/** `ids` are the film's clips in order; `names` the files they came from; `spans` how long each plays, once known. */
export function clipWords(said: string, ids: ReadonlyArray<string>, names: ReadonlyArray<string>, spans?: ReadonlyArray<ClipSpan>): ClipWords {
  const words = wordsOf(names);
  const ops: ClipOpInput[] = [];
  const rest: string[] = [];
  let nothing: string | undefined;
  // Where a voice starts is known once ingest has heard it, and not before.
  const measured = spans?.some((s) => "live" in s) === true;
  for (const clause of clauses(said)) {
    const dead = deadIn(clause, ids, words, spans);
    if (dead !== undefined) { ops.push(...dead); if (dead.length === 0) nothing = "There is no dead time to trim there: something is said, heard or moving from end to end."; continue; }
    const whole = (measured ? leadOf(clause, ids, words) : undefined) ?? (spans !== undefined ? moveOf(clause, ids, words) : undefined) ?? wholeTo(clause, ids, spans) ?? oneTo(clause, ids, words, spans);
    if (whole !== undefined) { ops.push(...whole); continue; }
    const fade = transitionIn(clause, ids.slice(1)) ?? { ops: [], left: clause };
    const named = placesIn(clause, words).some((i) => i >= 0);
    const music = named || clipsNamed(clause, ids).size > 0 ? undefined : musicIn(clause, fade.left);
    const read = music === undefined ? fade : { ops: [...fade.ops, ...music.ops], left: music.left };
    // "first" says something only of a clip it names: `orderOf` reads those, and only those.
    const left = named ? withoutNames(read.left, words).replace(ORDER, " ") : read.left;
    if (nothingIn(left.replace(JOIN, " "))) ops.push(...read.ops);
    else rest.push(clause);
  }
  // A voice is led from where its clip ends up starting: after every trim, wherever it was said.
  ops.sort((a, b) => Number(a.op === "lead") - Number(b.op === "lead"));
  return { ops, rest: rest.join(", "), ...(nothing === undefined ? {} : { nothing }) };
}

/** The files in the order the words give; the order attached when they give none. */
export function orderOf(said: string, names: ReadonlyArray<string>): string[] {
  const words = wordsOf(names);
  // "A after B" is not the order they are named in: the attached order stands, and the cutter moves them.
  const read = clauses(said).filter((c) => !/\b(?:after|before)\b/iu.test(c));
  const first = read.map((c) => ({ c, at: placesIn(c, words) }))
    .find(({ c, at }) => /\bfirst\b|\bstart(?:ing)?\s+with\b/iu.test(c) && at.filter((i) => i >= 0).length === 1);
  if (first !== undefined) {
    const lead = names[first.at.findIndex((i) => i >= 0)]!;
    return [lead, ...names.filter((n) => n !== lead)];
  }
  const at = placesIn(read.join(" "), words);
  return at.some((i) => i < 0) ? [...names] : names.map((n, i) => [n, at[i]!] as const).sort((a, b) => a[1] - b[1]).map(([n]) => n);
}
