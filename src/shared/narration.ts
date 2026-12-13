import { splitSentences } from "@shared/sentences.ts";
import { languageNamed } from "@shared/voices.ts";

/**
 * The owner's own narration, and the language a run is in, read out of a sentence
 * (ADR 0032). qwen 7B writes poor Hindi — invented words, two sentences for sixty asked
 * — so a Hindi film speaks the owner's lines word for word and qwen only pictures them.
 */
const DEVANAGARI = /\p{Script=Devanagari}/u;
export const hasDevanagari = (text: string): boolean => DEVANAGARI.test(text);

/**
 * `with this narration: "…"` — quoted, after a word that says it is the narration. A
 * quote alone is not enough: "a video about the song "Imagine"" names a subject.
 */
const QUOTED = /[\s,;:.—-]*(?:(?:with|using|and)\s+)?(?:(?:this|the|my|these)\s+)?(?:narration|voice-?over|script|lines)\s*[:：-]?\s*["“«]([\s\S]+?)["”»]\s*\.?\s*$/iu;
/** Devanagari to the end, holding at least one sentence end: a Hindi word alone is a subject. */
const DEVANAGARI_TAIL = /[\s,;:.—-]*(?:(?:with|using)\s+(?:this|the|my)\s+(?:narration|voice-?over|script)\s*[:：-]?\s*)?["“]?(\p{Script=Devanagari}[\s\S]*[।॥.!?][\s\S]*?)["”]?\s*$/u;

/** The topic with any narration taken off its end, and the narration, verbatim. */
export function narrationIn(rawTopic: string): { topic: string; narration?: string } {
  const m = QUOTED.exec(rawTopic) ?? DEVANAGARI_TAIL.exec(rawTopic);
  const narration = m?.[1]?.trim();
  if (m === null || narration === undefined || narration === "") return { topic: rawTopic };
  const topic = rawTopic.slice(0, m.index).trim();
  // "/run <narration>" says no subject at all: its first line is the best title anyone wrote.
  return { topic: topic === "" ? (splitSentences(narration)[0] ?? narration) : topic, narration };
}

/** "hindi", "हिंदी" before the topic: the run's language, as ISO 639-1. */
export function languageIn(prefix: string): string | undefined {
  if (/हिंदी|हिन्दी/u.test(prefix)) return "hi";
  for (const word of prefix.toLowerCase().split(/[^a-z]+/u)) {
    const code = languageNamed(word);
    if (code !== undefined) return code;
  }
  return undefined;
}

/** One sentence per line: the shape the fixture keeps the owner's narration in. */
export const narrationLines = (text: string): string =>
  text.split(/\n+/u).flatMap((line) => splitSentences(line)).join("\n");

type Timed = { word: string; startMs: number; endMs: number };

/**
 * The script's own words at whisper's times. whisper-small spells Hindi loosely
 * ("चिंटी" for "चींटी"), and a caption must say what the owner wrote. Same count:
 * each word takes its timing. Otherwise the words share whisper's span by length —
 * coarser, but every word is the owner's and none is lost.
 */
export function onScript(text: string, words: ReadonlyArray<Timed>): Timed[] {
  const script = text.split(/\s+/u).filter((w) => w !== "");
  if (words.length === 0 || script.length === 0) return [];
  if (script.length === words.length) return words.map((w, i) => ({ ...w, word: script[i]! }));
  const from = words[0]!.startMs;
  const span = words.at(-1)!.endMs - from;
  const total = script.reduce((n, w) => n + [...w].length, 0);
  let at = 0;
  return script.map((word) => {
    const startMs = from + Math.round((at / total) * span);
    at += [...word].length;
    return { word, startMs, endMs: from + Math.round((at / total) * span) };
  });
}
