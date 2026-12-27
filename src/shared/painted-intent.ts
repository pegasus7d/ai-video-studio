/**
 * Whether the words ask for a film MiniMax H3 paints (ADR 0043), and what the chat says it costs.
 * "3D" and "cartoon" always do. "Animated" does when pictures came with it, since somebody who
 * sends a character wants that character moving; without pictures it stays motion over stills.
 */
const PAINTED = /\b(?:3-?d|cartoons?)\b/iu;
const ANIMATED = /\b(?:animated|animation)\b/iu;
/** Characters who speak to each other (ADR 0044). */
const TALKING = /\b(?:talking|dialogue|conversation)\s+(?:scene|film|video|reel|short|clip)\b/iu;
const FULL = String.raw`(?:in|at|with)?\s*(?:full|final|best|high)[\s-]+quality`;
const FULL_BEFORE = new RegExp(String.raw`\b${FULL}\b`, "iu");
const FULL_TRAILING = new RegExp(String.raw`[\s,]+${FULL}[\s.!]*$`, "iu");

/** Undefined: another kind of film. Only the words before the topic say the style; quality may also close the sentence. */
export function paintedIn(said: string, topic: string, pictures: boolean): { topic: string; full: boolean } | undefined {
  const at = said.indexOf(topic);
  const before = at < 0 ? "" : said.slice(0, at);
  if (!TALKING.test(before) && !PAINTED.test(before) && !(pictures && ANIMATED.test(before))) return undefined;
  const bare = topic.replace(FULL_TRAILING, "").trim();
  return { topic: bare === "" ? topic : bare, full: FULL_BEFORE.test(before) || bare !== topic.trim() };
}

/** Whether it is the kind of painted film whose characters talk to each other: said before the topic, too. */
export const talkingIn = (said: string, topic: string): boolean => TALKING.test(said.slice(0, Math.max(0, said.indexOf(topic))));

/**
 * One clip of 175 frames (7.3 s) on a Colab T4, measured 2026-12-27 (docs/experiments.md): 771 s at 352x608, 26 min at 480x832.
 * ponytail: straight-line in the film's length; add a second measured length if short shots turn out dearer.
 */
const CLIP_S = 175 / 24;
const PREVIEW_S = 771;
const FINAL_S = 26 * 60;

export const spoken = (minutes: number): string => {
  const m = Math.round(minutes);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 === 0 ? "" : ` ${m % 60} min`}`;
};

/** Minutes of a Colab T4 for a film this long. One take has nothing to pick from, so its final is painted straight away. */
export function paintedMinutes(o: { minutes: number; takes: number; full: boolean }): number {
  const previews = o.full && o.takes === 1 ? 0 : o.takes * PREVIEW_S;
  return (o.minutes * 60 / CLIP_S) * (previews + (o.full ? FINAL_S : 0)) / 60;
}

/** What will be painted and how long it takes. */
export function paintedSaid(o: { minutes: number; takes: number; full: boolean }): string {
  const time = spoken(paintedMinutes(o));
  return `${o.full ? "full quality" : "small previews"}, about ${time} on a Colab T4 (estimate)${o.full ? "" : " — ask for “full quality” when you like it"}`;
}

/** A line of 5 s took 9 min at 352x608 (docs/08-running.md); how many lines there are is the writer's. */
export const talkingSaid = (full: boolean): string =>
  `one shot a line, about ${full ? Math.round((9 * FINAL_S) / PREVIEW_S) : 9} min a shot on a Colab T4 (estimate)${full ? "" : " — ask for “full quality” when you like it"}`;
