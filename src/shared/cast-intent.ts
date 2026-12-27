import { nobody, NARRATOR } from "@shared/cast.ts";
import { voiceNamed } from "@shared/voice-list.ts";
import { STYLE_WORDS, styleWords } from "@shared/voice-style.ts";

/** A change to the cast said in plain words, with no model (ADR 0051). Words about anything else are left to the rest of the chat. */
export type CastSaid =
  | { readonly kind: "voice"; readonly who: string; readonly voice: string }
  | { readonly kind: "style"; readonly who: string; readonly word: string; readonly how: "more" | "less" }
  | { readonly kind: "refused"; readonly says: string };

/** What "the ___ voice" is about when it is not a person. */
const THINGS = /^(?:it|its|this|that|my|your|film|video|reel|clip|movie|story|scene|shot|song|music)\b/iu;

export function castSaid(text: string, names: ReadonlyArray<string>): CastSaid | undefined {
  const t = text.trim().replaceAll("’", "'").replace(/[.!]+$/u, "");
  const known = (who: string) => [...names, NARRATOR].find((n) => n.toLowerCase() === who.toLowerCase());
  const missing = (who: string): CastSaid | undefined => (THINGS.test(who) || who.includes(" ") ? undefined : { kind: "refused", says: nobody(who, names) });

  let m = /^(?:let\s+)?(?:the\s+)?(.+?)\s+(?:uses?|should use|gets?|speaks? (?:as|with|in))\s+(?:the\s+voice\s+)?(\w+)(?:'s\s+voice|\s+voice)?$/iu.exec(t);
  const give = /^(?:use|give)\s+(\w+)\s+(?:for|to)\s+(?:the\s+)?(.+?)(?:'s\s+voice)?$/iu.exec(t);
  const pair = m !== null ? [m[1]!, m[2]!] as const : give !== null ? [give[2]!, give[1]!] as const : undefined;
  if (pair !== undefined) {
    const [who, voice] = [known(pair[0]), voiceNamed(pair[1])];
    if (voice === undefined) return undefined; // "Vikram uses the ladder" is a story, not a voice
    // Maya's voices are names nobody uses for anything else here; Kokoro has a River and an Echo.
    return who !== undefined ? { kind: "voice", who, voice: voice.id } : voice.engine === "maya2" ? missing(pair[0]) : undefined;
  }

  m = /^(?:change|set|switch)\s+(?:the\s+)?(.+?)(?:'s)?\s+voice\s+to\s+(.+)$/iu.exec(t);
  if (m !== null) {
    const [who, voice] = [known(m[1]!), voiceNamed(m[2]!)];
    if (who === undefined) return missing(m[1]!);
    return voice === undefined ? { kind: "refused", says: `There is no voice called ${m[2]!}.` } : { kind: "voice", who, voice: voice.id };
  }

  m = /^make\s+(?:the\s+)?(.+?)'s\s+voice\s+(?:sound\s+)?(.+)$/iu.exec(t) ?? /^make\s+(?:the\s+)?(.+?)\s+(?:sound|speak|talk)\s+(.+)$/iu.exec(t)
    ?? /^give\s+(?:the\s+)?(.+?)\s+an?\s+(.+?)\s+voice$/iu.exec(t);
  if (m === null) return undefined;
  const who = known(m[1]!);
  if (who === undefined) return missing(m[1]!);
  const word = styleWords(m[2]!).split(", ")[0]!.replace("very ", "");
  if (word === "") return { kind: "refused", says: `I can make a voice ${STYLE_WORDS}, or give ${who} another voice. I cannot do “${m[2]!}”.` };
  return { kind: "style", who, word, how: /\b(?:less|not)\b/iu.test(m[2]!) ? "less" : "more" };
}
