import { similarity } from "@shared/film-check/repeats.ts";
import { THRESHOLDS } from "@shared/film-check/rules.ts";

/**
 * Is this image prompt ONE photograph, written for the picture and not the words?
 *
 * Quality plan 2, section A. FLUX.2 has no negative prompt ("describe what you want,
 * not what you don't"), so "no split screen" in the prompt does nothing: a collage has
 * to be kept out of the prompt itself. The run that found this asked for "two types
 * ... side by side" and "a close-up ... and then a close-up" and got two-panel images.
 *
 * `while` sometimes rejects a fine prompt ("steam rising while a light glows"); the
 * cost is one ~2 s repair call, which is cheaper than a collage.
 */
const TWO_PICTURES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bside by side\b/iu, "side by side"],
  [/\bsplit[- ]screen\b/iu, "split screen"],
  [/\band then\b/iu, "and then"],
  [/,\s*then\b/iu, ", then"],
  [/\bfollowed by\b/iu, "followed by"],
  [/\bbefore and after\b/iu, "before and after"],
  [/\b(?:vs\.?|versus)(?=\s|$)/iu, "versus"],
  [/\bcompar(?:ed|ison|ing)\b/iu, "a comparison"],
  [/\b(?:collage|montage|diptych|triptych)\b/iu, "a collage"],
  [/\b(?:sequence|series) of\b/iu, "a sequence"],
  [/\b(?:two|three|several|multiple|both) (?:types|kinds|panels|views|images|pictures|versions|stages)\b/iu, "several pictures"],
  [/\bon the left\b.*\bon the right\b/iu, "left and right halves"],
  [/\bwhile\b/iu, "two things at once (while)"],
];

/** Diagram words the pack already bans in prose: a diffusion model draws gibberish labels. */
const DIAGRAM = /\b(?:cross[- ]section|cutaway|diagram|infographic)s?\b/iu;

/** The fewest words a description of a picture can have and still say subject and place. */
const MIN_WORDS = 4;

/**
 * An animal story has no people in it (owner, ADR 0032 addendum): run_mxloujc0, about ants,
 * drew a man at the boulder and a human face for "face partially hidden". A topic naming an
 * animal and no person is one; a person named in its picture is asked again.
 */
const ANIMAL = /\b(?:ants?|bees?|wasps?|beetles?|insects?|butterfl(?:y|ies)|spiders?|birds?|eagles?|owls?|crows?|penguins?|fish|sharks?|whales?|dolphins?|octop(?:us|i)|turtles?|frogs?|snakes?|lizards?|crocodiles?|cats?|dogs?|wolf|wolves|foxes|fox|bears?|lions?|tigers?|leopards?|elephants?|giraffes?|zebras?|horses?|deer|rabbits?|mice|mouse|squirrels?|monkeys?|apes?|gorillas?|animals?|wildlife|creatures?)\b/iu;
const PERSON = /\b(?:man|men|woman|women|person|people|persons|human|humans|boy|boys|girl|girls|child|children|kid|kids|farmer|worker|workers|hunter|someone|hands?|faces?|fingers?)\b/iu;
export const animalStory = (topic: string): boolean => ANIMAL.test(topic) && !PERSON.test(topic);

/** Of an animal rather than a place: a picture of "wide wings" is a picture of a bird. */
const PARTS = /\b(?:wings?|feathers?|beaks?|paws?|tails?|fur|hoov?es|hoof|claws?|talons?|flocks?|herds?)\b/iu;
/** The first word naming an animal, if any. */
export const creatureIn = (text: string): string | undefined => ANIMAL.exec(text)?.[0];
/** Whether it shows a part of an animal: "wings spread wide" is a picture of a bird. */
export const partIn = (text: string): boolean => PARTS.test(text);
/** The first word that puts anyone in a place: an animal, a part of one, or a person (a cliff's face is not one). */
export const someoneIn = (text: string): string | undefined =>
  (ANIMAL.exec(text) ?? PARTS.exec(text) ?? PERSON.exec(text.replace(/\b(?:cliff|rock|mountain)\s+faces?\b/giu, "")))?.[0];

/** The reason a prompt is rejected, or undefined when it is one photograph. */
export function checkImagePrompt(prompt: string, lineText: string, opts: { animals?: boolean } = {}): string | undefined {
  const person = opts.animals === true ? PERSON.exec(prompt) : null;
  if (person !== null) return `a person in an animal story ("${person[0]}"): show only the animals, no people`;
  // FLUX reads English. A Hindi line tempts qwen to describe it in Hindi (ADR 0032).
  if (/(?=\p{L})\P{Script=Latin}/u.test(prompt)) return "not in English: describe the picture in English";
  const words = prompt.trim().split(/\s+/u).filter((w) => w !== "");
  if (words.length < MIN_WORDS) return `too short: under ${MIN_WORDS} words`;
  for (const [re, what] of TWO_PICTURES) if (re.test(prompt)) return `two pictures in one: ${what}`;
  const diagram = DIAGRAM.exec(prompt);
  if (diagram !== null) return `a diagram, not a photograph: ${diagram[0]}`;
  if (similarity(prompt, lineText) >= THRESHOLDS.narration.maxSimilarity) return "it repeats the narration instead of describing a picture";
  return undefined;
}

/** One line's description, after alignment and repair. */
export interface AlignedPrompt<T> {
  /** The description to draw, or undefined: nothing valid came back, use the fallback. */
  readonly item: T | undefined;
  /** Why it was asked again, when it was: one note per repaired line. */
  readonly repaired?: string;
}

/**
 * Pair a reply's descriptions with the lines they were written for.
 *
 * A reply whose count differs from the lines is NEVER paired by position: that is the
 * bug that put every picture one shot late (quality plan 2, section 0). Each line then
 * gets its own call; a description that fails `checkImagePrompt` gets one more call
 * that says why. `ask(i, reason)` is that per-line call; it returns undefined on a
 * reply with no description.
 */
export async function alignPrompts<T extends { readonly imagePrompt: string }>(
  lines: ReadonlyArray<string>,
  reply: ReadonlyArray<T | undefined>,
  ask: (index: number, reason?: string) => Promise<T | undefined>,
  opts: { animals?: boolean } = {},
): Promise<Array<AlignedPrompt<T>>> {
  const fromReply = reply.length === lines.length;
  const out: Array<AlignedPrompt<T>> = [];
  for (const [i, line] of lines.entries()) {
    let item = fromReply ? reply[i] : await ask(i);
    let repaired = fromReply ? undefined : `the reply had ${reply.length} descriptions for ${lines.length} lines`;
    const why = item === undefined ? "no description" : checkImagePrompt(item.imagePrompt, line, opts);
    if (why !== undefined) {
      item = await ask(i, why);
      repaired = why;
      if (item !== undefined && checkImagePrompt(item.imagePrompt, line, opts) !== undefined) item = undefined;
    }
    out.push({ item, ...(repaired === undefined ? {} : { repaired }) });
  }
  return out;
}
