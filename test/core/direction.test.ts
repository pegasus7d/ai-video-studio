import { describe, expect, test } from "bun:test";
import { Direction, directionPrompt } from "@core/direction.ts";

/**
 * The film's look as NUMBERS, not adjectives.
 *
 * HyperFrames' spec.md: "Adjectives are where the default look lives. Given
 * 'premium, modern, clean', the model fills every gap with its own defaults, and they
 * look the same in every run." Our entire art direction is four adjectives —
 * "cinematic still, muted colour grade, shallow depth of field, natural light" — and
 * tonight proved the cost of a gap: a film about a Roman aqueduct came out full of
 * hard hats, because nothing said what period it was.
 *
 * This slice adds NO behaviour. Every default is today's value to the character, and
 * the test that matters is that composing a default Direction produces the exact
 * string the provider has always sent.
 */
describe("the defaults are today, exactly", () => {
  const d = Direction.parse({});

  test("the style line is byte-identical to the literal the provider sent", () => {
    expect(d.look.prompt)
      .toBe("cinematic still, muted colour grade, shallow depth of field, natural light");
  });

  test("a default Direction composes to that and nothing more", () => {
    // Era is empty by default, so an existing run's prompt cannot change. A
    // migration that quietly improved the output would be impossible to tell from
    // a migration that broke it.
    expect(directionPrompt(d)).toBe(d.look.prompt);
  });

  test("grain and vignette keep the numbers the composition already uses", () => {
    expect(d.look.grainPct).toBe(15);
    expect(d.look.vignettePct).toBe(28);
  });
});

describe("the era, which is the gap that cost us a film", () => {
  test("naming a period puts it in the prompt, ahead of the style", () => {
    const d = Direction.parse({ look: { era: "Roman imperial, first century" } });
    expect(directionPrompt(d).startsWith("Roman imperial, first century")).toBe(true);
    expect(directionPrompt(d)).toContain("cinematic still");
  });

  test("an empty era adds no comma, so the string stays clean", () => {
    expect(directionPrompt(Direction.parse({ look: { era: "" } })))
      .toBe(Direction.parse({}).look.prompt);
  });
});

describe("what it refuses", () => {
  test("a colour that is not a colour is refused, not coerced", () => {
    expect(() => Direction.parse({ look: { ground: "darkish" } })).toThrow();
  });

  test("a percentage outside 0-100 is refused", () => {
    expect(() => Direction.parse({ look: { grainPct: 140 } })).toThrow();
  });

  test("an unknown field is refused rather than silently dropped", () => {
    // The same reason every tool input is strict: a misspelling that vanishes is a
    // setting someone believes they changed.
    expect(() => Direction.parse({ look: { grainPercent: 15 } })).toThrow();
  });
});

describe("what a run records", () => {
  test("the whole direction hashes, so two films can be told apart by their look", () => {
    const a = Direction.parse({});
    const b = Direction.parse({ look: { era: "Roman" } });
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
  });
});
