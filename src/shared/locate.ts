import type { OcrWord } from "@shared/ocr.ts";
export type { OcrWord } from "@shared/ocr.ts";

/**
 * "The Export button" → a point on the screenshot, for a model that cannot see
 * (plan 07 §4.2). HyperFrames narrows a point with a numbered grid a vision model
 * reads [HF §B]; ours hands a text model the OCR's words as a CLOSED list and takes
 * back one id, or a question. The point is that word's centre — code's arithmetic,
 * never the model's. An unlabelled target (an icon) cannot be on the list, so the
 * honest answer there is a question and a point the person gives.
 */
export type LocateResult =
  | { found: true; id: string; text: string; box: OcrWord["box"]; point: { x: number; y: number } }
  | { found: false; ask: string };

/** Whatever chooses: the model through `agents/locator`, a test, or the text baseline. */
export type Pick = (target: string, list: string) => Promise<{ id?: string | undefined; ask?: string | undefined }>;

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/** One line a word: id, what it says, where its centre is. */
export const listOf = (words: ReadonlyArray<OcrWord>): string => words
  .map((w) => `${w.id} "${w.text}" at x ${pct(w.box.x + w.box.w / 2)}, y ${pct(w.box.y + w.box.h / 2)}`).join("\n");

export async function locate(target: string, words: ReadonlyArray<OcrWord>, pick: Pick): Promise<LocateResult> {
  const answer = await pick(target, listOf(words)).catch(() => ({ id: undefined, ask: undefined }));
  const w = words.find((x) => x.id === answer.id);
  if (w === undefined) {
    return { found: false, ask: answer.ask ?? `I cannot find "${target}" among the words on this screen. Where is it?` };
  }
  const point = { x: round(w.box.x + w.box.w / 2), y: round(w.box.y + w.box.h / 2) };
  return { found: true, id: w.id, text: w.text, box: w.box, point };
}

const round = (v: number): number => Math.round(v * 1e6) / 1e6;
const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** Words a request uses to describe a target rather than name it. */
const GENERIC = new Set(["the", "a", "an", "button", "icon", "tab", "link", "menu", "page", "section", "folder",
  "in", "on", "at", "of", "to", "that", "top", "left", "right", "sidebar", "navigation", "filter", "view", "field"]);

/**
 * The no-model baseline: the first word on screen that the request names, longest
 * name first; nothing named, a question. What qwen has to beat.
 */
export const textPick: Pick = async (target, list) => {
  const names = target.split(/\s+/u).map(norm).filter((w) => w.length > 1 && !GENERIC.has(w)).sort((a, b) => b.length - a.length);
  const lines = list.split("\n").map((l) => /^(\S+) "(.*)" at/u.exec(l)).filter((m) => m !== null);
  for (const name of names) {
    const hit = lines.find((m) => norm(m[2] as string) === name);
    if (hit !== undefined) return { id: hit[1] };
  }
  return { ask: `Which of the things on screen is "${target}"?` };
};
