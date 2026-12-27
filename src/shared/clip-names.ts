import { clipsNamed, wholeClips } from "@shared/preserve-set.ts";

/** Which clips a phrase is about: by the words of their file names, by number, by place. */
const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/gu, "");

/** The words of each file name that only it has: `clip1-juno.mp4` beside `clip2-spiderman.mp4` is "juno". */
export function wordsOf(names: ReadonlyArray<string>): string[][] {
  const split = names.map((n) => [...new Set(n.replace(/\.[^.]+$/u, "").toLowerCase().split(/[^\p{L}\p{N}]+/u))]
    .filter((w) => w.length >= 3 && !/^(?:clip|video|final|film|reel|short)?\d*$/u.test(w)));
  return split.map((ws, i) => ws.filter((w) => !split.some((o, j) => names[j] !== names[i] && o.includes(w))));
}

/** Where a clause names each file, by its own words, hyphens and spaces ignored ("Spider-Man"). -1 where it does not. */
export const placesIn = (clause: string, words: ReadonlyArray<ReadonlyArray<string>>): number[] => words.map((ws) => {
  const at = ws.map((w) => squash(clause).indexOf(w)).filter((i) => i >= 0);
  return at.length === 0 ? -1 : Math.min(...at);
});

/** A clause with the names of the files it mentions taken out. */
export const withoutNames = (clause: string, words: ReadonlyArray<ReadonlyArray<string>>): string =>
  words.flat().reduce((s, w) => s.replace(new RegExp([...w].join(String.raw`[\s_-]*`) + "(?:['’]s\\b)?", "giu"), " "), clause);

/** The clips a phrase names, each as every piece it is in: one with its pauses cut out is still one clip to a person. */
export function clipsIn(said: string, ids: ReadonlyArray<string>, words: ReadonlyArray<ReadonlyArray<string>>): string[][] {
  const whole = wholeClips(ids);
  const byName = placesIn(said, words).flatMap((at, i) => (at < 0 ? [] : whole.filter((g) => g.includes(ids[i]!))));
  // An id that is not where a clip starts is one piece, asked for as that.
  const byPlace = [...clipsNamed(said, whole.map((g) => g[0]!))].flatMap((id) => whole.filter((g) => g[0] === id).concat(ids.includes(id) && !whole.some((g) => g[0] === id) ? [[id]] : []));
  return [...new Set([...byName, ...byPlace])];
}
