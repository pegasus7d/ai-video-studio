import type { Captions } from "@core/config/profile.schema.ts";

/** "add captions", "no captions": the whole message, so a caption's own words stay an edit of that caption. */
const W = String.raw`(?:captions|subtitles|subs|text\s+(?:below|at\s+the\s+bottom))`;
const WHERE = String.raw`(?:\s+(?:to|on|in|from|of)\s+(?:it|this|that|(?:the|this|my)\s+(?:video|film|reel)))?(?:[\s,]+please)?[\s.!]*$`;
const START = String.raw`^(?:please\s+|now\s+|ok(?:ay)?[\s,]+)*`;
const ON = new RegExp(`${START}(?:(?:add|show|enable|include|use|with|put(?:\\s+(?:in|on))?|turn\\s+on|(?:i\\s+)?want)\\s+(?:(?:the|some)\\s+)?${W}|(?:turn\\s+)?(?:the\\s+)?${W}\\s+on)${WHERE}`, "iu");
const OFF = new RegExp(`${START}(?:(?:remove|delete|hide|disable|drop|no|without|turn\\s+off|get\\s+rid\\s+of|take\\s+(?:out|off)|i\\s+don['’]?t\\s+want)\\s+(?:(?:the|any)\\s+)?${W}|(?:turn\\s+)?(?:the\\s+)?${W}\\s+off)${WHERE}`, "iu");

export const captionsIn = (said: string): Captions | undefined => (OFF.test(said) ? "off" : ON.test(said) ? "on" : undefined);

/** "…, with captions" in a request for a new film: at the end, or before what else it says about the film. */
const CLAUSE = /[,\s]+(?:and\s+|please\s+)*(with|without|no|add|show|include)\s+(?:the\s+)?(?:captions|subtitles)(?=\s*(?:[,.!]|$|and\b|please\b|(?:in|at)\s+(?:\d|vertical|portrait|landscape|widescreen|full|final|best|high)))/iu;
const BEFORE = /\b(?:(with|without|no)\s+(?:captions|subtitles)|(captioned|subtitled))\b/iu;

/** A sentence without that clause. */
export const uncaptioned = (said: string): string => said.replace(CLAUSE, "").trim();

/** The captions a request for a new film asks for, read from the words before its topic and the clause after it. */
export function captionsAsked(prefix: string, topic: string): Captions | undefined {
  const before = BEFORE.exec(prefix);
  const word = CLAUSE.exec(topic)?.[1] ?? before?.[1] ?? before?.[2];
  return word === undefined ? undefined : /^(?:without|no)$/iu.test(word) ? "off" : "on";
}
