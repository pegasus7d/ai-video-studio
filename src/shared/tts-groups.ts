/**
 * Lines spoken in groups, then cut back into one clip per shot (ADR 0032 addendum).
 *
 * Maya 2 is least stable on very short prompts and its A/B (`~/Lab/refs/evidence/hindi-voice/`)
 * spoke three lines a call. A beat is one line, so the group's audio is cut at the pauses
 * whisper hears between lines: captions and shots still line up one line to one shot.
 */
type Timed = { readonly word: string; readonly startMs: number; readonly endMs: number };

const wordsIn = (line: string): number => line.split(/\s+/u).filter((w) => w !== "").length;
/** Letters and vowel signs only: punctuation and spacing are not what whisper is judged on. */
const letters = (text: string): number => (text.match(/[\p{L}\p{M}\p{N}]/gu) ?? []).length;

/**
 * Up to `size` lines and `maxWords` words a call, in order; a last group under `minWords` words
 * joins the one before. 40 words are about 15 s of Ritvik: whisper's check hears one 30 s window.
 */
export function groupLines(lines: ReadonlyArray<string>, size = 3, minWords = 6, maxWords = 40): number[][] {
  const groups: number[][] = [];
  const words = (group: ReadonlyArray<number>): number => group.reduce((n, i) => n + wordsIn(lines[i] ?? ""), 0);
  for (const i of lines.keys()) {
    const open = groups.at(-1);
    if (open !== undefined && open.length < size && words([...open, i]) <= maxWords) open.push(i);
    else groups.push([i]);
  }
  const last = groups.at(-1);
  if (groups.length > 1 && last !== undefined && words(last) < minWords && words([...groups.at(-2)!, ...last]) <= maxWords) {
    groups.pop();
    groups.at(-1)!.push(...last);
  }
  return groups;
}

/**
 * Where to cut a group's audio between its lines, ms: one cut per boundary. Each boundary is
 * placed by length (whisper may split a word differently from the script), then moved to the
 * widest pause within two words of there — a sentence end is a breath — and cut in its middle.
 */
export function cutPoints(lines: ReadonlyArray<string>, words: ReadonlyArray<Timed>): number[] {
  if (lines.length < 2 || words.length < 2) return [];
  const total = letters(lines.join(" "));
  const heard: number[] = [];
  let sum = 0;
  for (const w of words) heard.push((sum += letters(w.word)));
  const cuts: number[] = [];
  let said = 0;
  let floor = 0;
  for (const line of lines.slice(0, -1)) {
    said += letters(line);
    const target = (said / total) * sum;
    // The gap after word j: the boundary candidate nearest the line's share of the letters.
    let j = heard.findIndex((h) => h >= target);
    if (j < 0) j = words.length - 2;
    const gap = (k: number) => (words[k + 1]?.startMs ?? 0) - (words[k]?.endMs ?? 0);
    let best = Math.min(Math.max(j, floor), words.length - 2);
    for (let k = Math.max(floor, j - 2); k <= Math.min(words.length - 2, j + 2); k++) if (gap(k) > gap(best)) best = k;
    cuts.push(Math.round(((words[best]?.endMs ?? 0) + (words[best + 1]?.startMs ?? 0)) / 2));
    floor = best + 1;
  }
  return cuts;
}

/** How much of the text whisper heard, by letters: under ~0.85 a line was dropped. */
export function coverage(text: string, heard: ReadonlyArray<string>): number {
  const want = letters(text);
  return want === 0 ? 1 : Math.min(1, letters(heard.join(" ")) / want);
}
