import { describe, expect, test } from "bun:test";
import { Direction, directionPrompt } from "@core/direction.ts";
import beats from "@providers/beats/ollama-qwen-beats.ts";

/**
 * The Direction reaching the thing it is supposed to direct.
 *
 * A look nobody applies is a document. The test that matters is the migration one:
 * a run with no direction must produce the identical style line, because any change
 * to a film from this slice would be a change nobody asked for.
 */
describe("the provider's style parameter", () => {
  test("its default is still the four adjectives, so no existing film moves", () => {
    const params = beats.params.parse({});
    expect((params as { style: string }).style)
      .toBe(Direction.parse({}).look.prompt);
  });

  test("a Direction with no era composes to exactly that default", () => {
    expect(directionPrompt(Direction.parse({})))
      .toBe((beats.params.parse({}) as { style: string }).style);
  });
});

describe("what a period changes", () => {
  test("it leads the style line a shot is drawn with", () => {
    const d = Direction.parse({ look: { era: "Roman imperial, first century" } });
    const style = directionPrompt(d);
    expect(style.indexOf("Roman")).toBeLessThan(style.indexOf("cinematic"));
  });

  test("and it is a parameter, so it reaches artifactId like any other", () => {
    // The whole point of putting it here rather than in a prompt string: change the
    // era and the images the old era produced are correctly stale.
    const withEra = beats.params.parse({ style: directionPrompt(
      Direction.parse({ look: { era: "Roman" } }),
    ) });
    const without = beats.params.parse({});
    expect((withEra as { style: string }).style)
      .not.toBe((without as { style: string }).style);
  });
});
