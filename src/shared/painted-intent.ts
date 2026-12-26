/**
 * Whether the words ask for a film MiniMax H3 paints (ADR 0043), and what the chat says it costs.
 * "3D" and "cartoon" always do. "Animated" does when pictures came with it, since somebody who
 * sends a character wants that character moving; without pictures it stays motion over stills.
 */
const PAINTED = /\b(?:3-?d|cartoons?)\b/iu;
const ANIMATED = /\b(?:animated|animation)\b/iu;
const FULL = String.raw`(?:in|at|with)?\s*(?:full|final|best|high)[\s-]+quality`;
const FULL_BEFORE = new RegExp(String.raw`\b${FULL}\b`, "iu");
const FULL_TRAILING = new RegExp(String.raw`[\s,]+${FULL}[\s.!]*$`, "iu");

/** Undefined: another kind of film. Only the words before the topic say the style; quality may also close the sentence. */
export function paintedIn(said: string, topic: string, pictures: boolean): { topic: string; full: boolean } | undefined {
  const at = said.indexOf(topic);
  const before = at < 0 ? "" : said.slice(0, at);
  if (!PAINTED.test(before) && !(pictures && ANIMATED.test(before))) return undefined;
  const bare = topic.replace(FULL_TRAILING, "").trim();
  return { topic: bare === "" ? topic : bare, full: FULL_BEFORE.test(before) || bare !== topic.trim() };
}

/**
 * One clip of 175 frames (7.3 s) on a Colab T4, measured 2026-12-27 (docs/experiments.md): 771 s at 352x608, 26 min at 480x832.
 * ponytail: straight-line in the film's length; add a second measured length if short shots turn out dearer.
 */
const CLIP_S = 175 / 24;
const PREVIEW_S = 771;
const FINAL_S = 26 * 60;

const spoken = (minutes: number): string => {
  const m = Math.round(minutes);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 === 0 ? "" : ` ${m % 60} min`}`;
};

/** What will be painted and how long it takes. One take has nothing to pick from, so its final is painted straight away. */
export function paintedSaid(o: { minutes: number; takes: number; full: boolean }): string {
  const previews = o.full && o.takes === 1 ? 0 : o.takes * PREVIEW_S;
  const time = spoken((o.minutes * 60 / CLIP_S) * (previews + (o.full ? FINAL_S : 0)) / 60);
  return `${o.full ? "full quality" : "small previews"}, about ${time} on a Colab T4 (estimate)${o.full ? "" : " — ask for “full quality” when you like it"}`;
}
