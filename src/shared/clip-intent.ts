import { MUSIC_MOODS, type ClipOpInput } from "@core/clip-ops.ts";
import { deadAsked, deadOps } from "@shared/dead-time.ts";
import { LENGTH, leadOf, moveOf, oneTo, wholeTo, type ClipSpan } from "@shared/clip-asks.ts";
import { clipsIn, placesIn, withoutNames, wordsOf } from "@shared/clip-names.ts";
import { wholeClips } from "@shared/preserve-set.ts";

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

const known = (words: string): RegExp => new RegExp(String.raw`\b(?:${words})\b`, "giu");
/** Words of a request to join: they carry no instruction of their own. */
const JOIN = known("please|can|could|you|i|want|would|like|to|join|combine|merge|stitch|concatenate|make|create|build|edit|turn|put|" +
  "these|those|this|them|it|the|my|both|all|two|three|four|five|2|3|4|5|a|an|one|single|new|clips?|videos?|reels?|shorts?|films?|footage|" +
  "together|into|in|from|of|as|with|and|use|using|" +
  "vertical|portrait|landscape|horizontal|widescreen|9\\s*[:x×]\\s*16|16\\s*[:x×]\\s*9|format|youtube|instagram|tiktok|story|conversation|dialogue");
const FADE = known("short|quick|long|slow|smooth|simple|nice|between|each|every|transitions?|for|join|add|clip");
const ORDER = known("first|second|last|next|start|begin|end|order|clip|line|part|question|reply|answer|response");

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

/** The dead time off the clips a clause names, or off all of them. Undefined: not asked, or not measured. */
function deadIn(clause: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>, spans: ReadonlyArray<ClipSpan> | undefined): ClipOpInput[] | undefined {
  const asked = deadAsked(withoutNames(clause, words));
  if (asked === undefined || spans === undefined || !nothingIn(asked.rest)) return undefined;
  const named = new Set([...clipsIn(clause, ids, words), ...clipsIn(asked.where, ids, words)].flat());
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
    const fade = transitionIn(clause, wholeClips(ids).slice(1).map((g) => g[0]!)) ?? { ops: [], left: clause };
    const named = placesIn(clause, words).some((i) => i >= 0);
    const music = clipsIn(clause, ids, words).length > 0 ? undefined : musicIn(clause, fade.left);
    const read = music === undefined ? fade : { ops: [...fade.ops, ...music.ops], left: music.left };
    // "first" says something only of a clip it names: `orderOf` reads those, and only those.
    const left = named ? withoutNames(read.left, words).replace(ORDER, " ") : read.left;
    if (nothingIn(left.replace(JOIN, " "))) ops.push(...read.ops);
    else rest.push(clause);
  }
  // A voice is led from where its clip ends up starting: after every trim, wherever it was said.
  // Pauses go last: they leave a clip in pieces, and the others were read of it whole.
  const turn = (op: ClipOpInput): number => (op.op === "cut_words" ? 2 : op.op === "lead" ? 1 : 0);
  ops.sort((a, b) => turn(a) - turn(b));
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
