import { z } from "zod";

/**
 * The film's look as numbers, not adjectives.
 *
 * HyperFrames' own `spec.md`: "Adjectives are where the default look lives. Given
 * 'premium, modern, clean', the model fills every gap with its own defaults, and they
 * look the same in every run. Every adjective you turn into a number is a decision
 * taken back from those defaults."
 *
 * Our entire art direction has been four adjectives, and tonight measured the cost of
 * one gap: a film about a Roman aqueduct came out full of men in hard hats, because
 * nothing in the pipeline said what period it was. The era lived in the topic and
 * never reached the image.
 *
 * Every default here is TODAY'S value to the character, so adopting this changes no
 * film. A migration that quietly improved the output would be impossible to tell from
 * one that broke it.
 */
const pct = z.number().min(0).max(100);
const hex = z.string().regex(/^#[0-9a-f]{6}$/iu, "a hex colour such as #141210");

export const Look = z.strictObject({
  /**
   * The period and place, in the words a diffusion model understands.
   *
   * Empty by default, which is today's behaviour: an existing run's prompt is
   * unchanged. Filled, it leads the prompt, because a drawing with no period gets
   * the present day and nothing downstream will correct it.
   */
  era: z.string().default(""),

  /** Appended to every image prompt. Today's literal, verbatim. */
  prompt: z.string().default(
    "cinematic still, muted colour grade, shallow depth of field, natural light",
  ),

  ground: hex.default("#141210"),
  ink: hex.default("#f4efe6"),
  accent: hex.default("#e0a458"),

  /** The numbers `composition.ts` already applies; here so they can be a decision. */
  grainPct: pct.default(15),
  vignettePct: pct.default(28),
});
export type Look = z.infer<typeof Look>;

export const Direction = z.strictObject({
  // The default is PARSED, not handed through. zod 4's `.default(value)` uses the
  // value as given, so `.default({})` would yield a literally empty look and every
  // field below would read `undefined` at run time while the types said otherwise.
  look: Look.default(() => Look.parse({})),
});
export type Direction = z.infer<typeof Direction>;

/**
 * The style line an image prompt carries.
 *
 * The era leads. A model reading "workers chiselling stone, cinematic still, Roman
 * imperial" weights the end of a prompt less than the start, and the period is the
 * thing that was being lost.
 */
export function directionPrompt(d: Direction): string {
  const era = d.look.era.trim();
  return era === "" ? d.look.prompt : `${era}, ${d.look.prompt}`;
}
