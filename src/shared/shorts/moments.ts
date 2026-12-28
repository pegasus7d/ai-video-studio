import type { Chapter } from "@shared/channel/publish-text.ts";
import type { PlanScene } from "@shared/channel/plan-tables.ts";
import { isHindi, type Short } from "@shared/shorts/shorts-file.ts";

/**
 * Three moments of an episode to make Shorts of (ADR 0057): the hook's scene, the riddle without its answer, and the
 * funniest scene. Rules over the chapters, the plan and the words Whisper heard; no model chooses, and a person edits.
 */
export interface Heard { readonly word: string; readonly startMs: number; readonly endMs: number }
export interface Film { readonly durationMs: number; readonly title: string; readonly chapters: ReadonlyArray<Chapter>; readonly plan: ReadonlyArray<PlanScene>; readonly words: ReadonlyArray<Heard> }
interface Scene { readonly name: string; readonly fromMs: number; readonly toMs: number; readonly plan?: PlanScene }

/** The quiet a cut needs: Whisper's word edges are loose, and shorter ones are inside a sentence. */
const GAP_MS = 250;
/** How much is heard before the first word: a breath, not a silence. */
const LEAD_MS = 400;

export interface Gap { readonly fromMs: number; readonly toMs: number }
export function wordGaps(words: ReadonlyArray<Heard>, durationMs: number): Gap[] {
  const out: Gap[] = [];
  let end = 0;
  for (const w of [...words, { startMs: durationMs, endMs: durationMs }]) {
    if (w.startMs - end >= GAP_MS) out.push({ fromMs: end, toMs: w.startMs });
    end = Math.max(end, w.endMs);
  }
  return out;
}
/** Where to cut at or near a time without cutting a word: the time itself when nobody speaks then, else the middle of the nearest gap. */
export function cutOnGap(atMs: number, gaps: ReadonlyArray<Gap>): number {
  if (gaps.length === 0 || gaps.some((g) => atMs >= g.fromMs && atMs <= g.toMs)) return atMs;
  const near = gaps.map((g) => (atMs < g.fromMs ? Math.min(g.fromMs + LEAD_MS, (g.fromMs + g.toMs) / 2) : Math.max(g.toMs - LEAD_MS, (g.fromMs + g.toMs) / 2)));
  return Math.round(near.reduce((a, b) => (Math.abs(b - atMs) < Math.abs(a - atMs) ? b : a)));
}
/** The last place to stop in a stretch; its end when nothing is said there. */
function lastStop(minMs: number, maxMs: number, gaps: ReadonlyArray<Gap>): number {
  const g = gaps.findLast((x) => x.fromMs < maxMs && x.toMs > minMs);
  return g === undefined ? cutOnGap(maxMs, gaps.filter((x) => x.toMs <= maxMs)) : Math.round(Math.min(maxMs, g.toMs, Math.max(minMs, g.fromMs + LEAD_MS)));
}

const letters = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
const pairs = (s: string): Map<string, number> => { const m = new Map<string, number>(), c = [...s]; for (let i = 0; i + 1 < c.length; i++) m.set(c[i]! + c[i + 1]!, (m.get(c[i]! + c[i + 1]!) ?? 0) + 1); return m; };
/** 0 to 1, by the letter pairs two texts share: Whisper writes पती for पति. */
export function alike(a: string, b: string): number {
  const [x, y] = [pairs(letters(a)), pairs(letters(b))], size = (m: Map<string, number>) => [...m.values()].reduce((n, v) => n + v, 0);
  let both = 0;
  for (const [k, n] of x) both += Math.min(n, y.get(k) ?? 0);
  return size(x) + size(y) === 0 ? 0 : (2 * both) / (size(x) + size(y));
}
/** Where a line is heard, or nothing when it is not clearly there. */
export function findLine(line: string, words: ReadonlyArray<Heard>, least = 0.5): (Gap & { readonly score: number }) | undefined {
  const n = line.split(/\s+/u).filter((w) => letters(w) !== "").length;
  let best: (Gap & { score: number }) | undefined;
  for (let i = 0; i < words.length; i++) for (let k = Math.max(1, n - 2); k <= n + 2 && i + k <= words.length; k++) {
    // As many words as the line has, unless another number fits clearly better: a misheard first word is still its first.
    const score = alike(line, words.slice(i, i + k).map((w) => w.word).join("")) - 0.05 * Math.abs(k - n);
    if (score >= least && score > (best?.score ?? 0)) best = { fromMs: words[i]!.startMs, toMs: words[i + k - 1]!.endMs, score };
  }
  return best;
}

/** The film's scenes: its chapters, each with its row of the plan, by name or else by number (the hook is 0). */
export const scenesOf = (f: Film): Scene[] => f.chapters.map((c, i) => {
  const plan = f.plan.find((p) => p.name === c.name) ?? f.plan.find((p) => p.n === i);
  return { name: c.name, fromMs: c.atMs, toMs: f.chapters[i + 1]?.atMs ?? f.durationMs, ...(plan === undefined ? {} : { plan }) };
});

const RIDDLE = /पहेली|riddle/iu, ANSWER = /जवाब|your answer/iu;
const FUNNY = /funny|comed|comic|laugh|playful|witty|teas|banter|joke|mock|spooky-fun|हा हा|मज़ेदार|हँस|betaal|बेताल/giu;
const text = (s: Scene): string => `${s.name} ${s.plan?.name ?? ""} ${s.plan?.about ?? ""} ${(s.plan?.lines ?? []).map((l) => l.line).join(" ")}`;
const END = {
  hi: { hook: "आगे क्या हुआ?\nपूरी कहानी 👇", riddle: "आपका जवाब?\nपूरा एपिसोड देखें 👇", funny: "हर हफ़्ते एक नई कहानी" },
  en: { hook: "What happened next?\nThe full story 👇", riddle: "Your answer?\nWatch the full episode 👇", funny: "A new story every week" },
} as const;

export function planShorts(f: Film): Short[] {
  const scenes = scenesOf(f), gaps = wordGaps(f.words, f.durationMs);
  const within = (s: Gap): Heard[] => f.words.filter((w) => w.startMs >= s.fromMs && w.endMs <= s.toMs);
  const start = (s: Scene): number => { const first = within(s)[0]; return first === undefined ? s.fromMs : cutOnGap(Math.max(s.fromMs, first.startMs - LEAD_MS), gaps); };
  const cut = (s: Scene, minS: number, maxS: number): { from: number; to: number } => {
    const from = start(s), to = Math.min(s.toMs, from + maxS * 1000);
    return { from: from / 1000, to: (to === s.toMs ? to : lastStop(from + minS * 1000, to, gaps)) / 1000 };
  };
  const end = END[isHindi(f.title + (scenes[0]?.name ?? "")) ? "hi" : "en"], cap = (s: string): string => [...s].slice(0, 80).join("");
  // "Series | Episode | …": the first part is the series'.
  const series = f.title.includes("|") ? f.title.split("|")[0]!.trim() : "";
  const out: Short[] = [], used = new Set<Scene>();

  // The hook is cut from a later scene, so what is said in it is said again there, in full.
  const hook = scenes[0], after = hook === undefined ? [] : f.words.filter((w) => w.startMs >= hook.toMs);
  const again = hook === undefined ? undefined : findLine(within(hook).map((w) => w.word).join(" "), after, 0.45);
  const full = again === undefined ? undefined : scenes.find((s) => again.fromMs >= s.fromMs && again.fromMs < s.toMs);
  const from = full ?? hook;
  if (from !== undefined) { used.add(from); out.push({ id: "hook", title: cap(`${from.name}…`), end: end.hook, parts: [cut(from, 30, 40)], framing: [], ...(full === undefined ? { note: "The hook's scene was not found again later in the film: this is the opening itself." } : {}) }); }

  const riddle = scenes.find((s) => RIDDLE.test(s.name)) ?? scenes.findLast((s) => RIDDLE.test(text(s)));
  if (riddle !== undefined) {
    used.add(riddle);
    const lines = riddle.plan?.lines ?? [], asked = lines[0], answer = lines.find((l) => l.voice !== asked?.voice);
    const at = answer === undefined ? undefined : findLine(answer.line, within(riddle));
    const from = start(riddle), stop = at === undefined ? undefined : lastStop(from, at.fromMs, gaps);
    const first = stop === undefined || stop - from > 50_000 ? cut(riddle, 12, stop === undefined ? 20 : 50) : { from: from / 1000, to: stop / 1000 };
    const parts = [first], next = scenes[scenes.indexOf(riddle) + 1], left = Math.min(15, 55 - (first.to - first.from));
    if (next !== undefined && ANSWER.test(text(next)) && left >= 6) { used.add(next); parts.push(cut(next, 4, left)); }
    out.push({ id: "riddle", title: cap(`${riddle.name}:\n${asked?.line.split(",").at(-1)?.trim() ?? ""}`.replace(/:\n$/u, "")), end: end.riddle, parts, framing: [],
      ...(at === undefined ? { note: "I could not hear where the answer begins. Listen to the end: it must stop before it." } : {}) });
  }

  const funny = scenes.slice(1).filter((s) => !used.has(s) && s.toMs - s.fromMs >= 20_000).map((s) => ({ s, n: text(s).match(FUNNY)?.length ?? 0 }))
    .reduce<{ s: Scene; n: number } | undefined>((a, b) => (b.n > (a?.n ?? 0) ? b : a), undefined)?.s;
  if (funny !== undefined) out.push({ id: "funny", title: cap(funny.name), end: cap([end.funny, ...(series === "" ? [] : [series])].join("\n")), parts: [cut(funny, 25, 35)], framing: [] });
  return out;
}
