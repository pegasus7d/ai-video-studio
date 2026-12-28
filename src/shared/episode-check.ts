import type { Episode, EpisodeScene } from "@shared/episode.ts";

/**
 * What is wrong with a scene's plan, before anything is recorded or painted (ADR 0056). Each rule is a fault met while
 * Episode 1 was made by hand. `stop`: the scene is not made with it. `look`: it is, and somebody should look.
 */
export interface PlanProblem { readonly level: "stop" | "look"; readonly shot?: string; readonly what: string }

/** The 89 Hindi lines of Episode 1: 0.35 s a word and 0.3 more was right within 0.7 s. The real check measures the recording. */
export const spokenSeconds = (line: string): number => 0.3 + 0.35 * line.split(/\s+/u).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export const LONGEST_LINE_S = 4;
/** How far the guess is out: a line is said to be long only when it is long all the same. */
const GUESS_S = 0.7;
const words = (line: string): string[] => line.split(/[\s,.।!?…"“”-]+/u).filter(Boolean);

/** `pictures`: every picture there is, by name, with the hash of its bytes. */
export function planProblems(e: Episode, scene: EpisodeScene, pictures: Readonly<Record<string, string>>): PlanProblem[] {
  const out: PlanProblem[] = [];
  if (scene.shots.length === 0) out.push({ level: "stop", what: `scene ${scene.n} has no shots yet` });
  if (scene.bed.length === 0) out.push({ level: "look", what: `scene ${scene.n} has no bed: it is silent between its lines` });
  const seen = new Set<string>();
  for (const [i, s] of scene.shots.entries()) {
    const add = (level: PlanProblem["level"], what: string) => { out.push({ level, shot: s.id, what: `shot ${s.id}: ${what}` }); };
    const hash = pictures[s.picture];
    if (hash === undefined) add("stop", `there is no picture called ${s.picture}`);
    else if (e.approved[s.picture] !== hash && !seen.has(s.picture)) add("stop", `${s.picture} has not been looked at beside the approved close-ups (same face, same age, same eyes); approve it when it is right`);
    seen.add(s.picture);
    const before = scene.shots[i - 1];
    if (before !== undefined && before.picture === s.picture && before.moves === s.moves) add("look", "the same picture and move as the shot before: the two look like one long shot");
    if (s.line === undefined) { if (s.keys.length > 0) add("look", "it has key words and no line"); continue; }
    const [length, said] = [spokenSeconds(s.line), words(s.line)];
    if (length > LONGEST_LINE_S + GUESS_S) add("look", `its line is about ${length.toFixed(1)} s, and a line is 2 to ${LONGEST_LINE_S} s: shorten it, or make it two shots`);
    if (/[.।!?](?=\s*[^\s"”.।!?…])/u.test(s.line)) add("look", "a full stop inside a line makes a voice say a word twice; a comma does not");
    for (const key of s.keys) {
      const at = words(key).length === 0 ? -1 : said.indexOf(words(key)[0]!);
      if (at < 0) add("stop", `the key word ${key} is not in the line: put it back, or take the key word away`);
      else if (at === 0 && said.length > 1) add("look", `${key} is the first word, where a voice is weakest: put it later in the line`);
      else if (said.length === 1) add("look", `${key} is said alone, and is often misheard: give it another word`);
    }
  }
  return out;
}
