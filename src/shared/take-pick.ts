import { coverage } from "@shared/tts-groups.ts";

/** One take of a line, listened to: what Whisper heard over the scene's bed, and how long it is. */
export interface Take { readonly n: number; readonly durationMs: number; readonly heard: string }
export interface Wanted { readonly text: string; readonly keys: ReadonlyArray<string>; readonly minMs: number; readonly maxMs: number }

/** Spelling that is not sound: a nukta, a chandrabindu, and long vowels standing alone, which Whisper writes either way. */
const sounds = (t: string): string => t.normalize("NFD").replaceAll("\u093c", "").replaceAll("ँ", "ं").replaceAll("ई", "इ").replaceAll("ऊ", "उ").toLowerCase();
const wordsOf = (t: string): string[] => sounds(t).split(/[\s,.।!?…"“”-]+/u).filter(Boolean);
export const missingKeys = (t: Take, keys: ReadonlyArray<string>): string[] => {
  const heard = ` ${wordsOf(t.heard).join(" ")} `;
  return keys.filter((k) => !heard.includes(` ${wordsOf(k).join(" ")} `));
};
const MIN_HEARD = 0.7;

/**
 * The best take, or why there is none. Heard first, then of a length a shot can carry, then the most words; the earliest of
 * equals, which is the one closest to how the voice was picked.
 */
export function pickTake(takes: ReadonlyArray<Take>, want: Wanted): { readonly take: Take } | { readonly why: string } {
  const heard = takes.map((take) => ({ take, missing: missingKeys(take, want.keys), share: coverage(want.text, [take.heard]) }));
  const count = `in ${takes.length} take${takes.length === 1 ? "" : "s"}`;
  const clear = heard.filter((h) => h.missing.length === 0);
  if (clear.length === 0) return { why: `the key word ${[...new Set(heard.flatMap((h) => h.missing))].join(", ")} was not heard ${count}: put it later in the line, give the line a plainer feeling, or use another word` };
  const said = clear.filter((h) => h.share >= MIN_HEARD);
  if (said.length === 0) return { why: `the line was not heard ${count}: at best ${Math.round(Math.max(...clear.map((h) => h.share)) * 100)} % of it` };
  const fits = said.filter((h) => h.take.durationMs <= want.maxMs);
  if (fits.length === 0) return { why: `its shortest take is ${(Math.min(...said.map((h) => h.take.durationMs)) / 1000).toFixed(1)} s, and a line is ${want.minMs / 1000} to ${want.maxMs / 1000} s: shorten the line, not the shot` };
  return { take: fits.reduce((a, b) => (b.share > a.share ? b : a)).take };
}
