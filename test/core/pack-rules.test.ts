import { describe, expect, test } from "bun:test";
import { breaches, RULES } from "@core/pack-rules.ts";

/**
 * Checking a stage agent's output against the rules its own pack demands.
 *
 * The narrator's instruction says "No headings, no bullet points, no stage
 * directions, no meta commentary", and until now nothing verified any of it. Its
 * pack hash reaches `artifactId`, so editing that wording invalidates every script
 * the old wording wrote — a change with real consequences and no number beside it.
 *
 * These are not judgements of prose. They are the pack's OWN prohibitions, which is
 * what makes them checkable at all: a model told not to use bullet points either did
 * or did not.
 */
describe("the narrator's own rules", () => {
  const check = (text: string) => breaches("narrator", text).map((b) => b.rule);

  test("plain speakable prose passes", () => {
    expect(check(
      "The aqueduct fell one foot every three hundred. Water moved because the stone did not.",
    )).toEqual([]);
  });

  test("a markdown heading is a breach — nobody can speak a hash", () => {
    expect(check("## The aqueducts\nWater ran downhill.")).toContain("no-headings");
  });

  test("bullet points are a breach, dash or asterisk", () => {
    expect(check("- Water ran downhill.\n- The stone held.")).toContain("no-bullets");
    expect(check("* Water ran downhill.")).toContain("no-bullets");
  });

  test("a stage direction is a breach: it is written to be read, not spoken", () => {
    expect(check("[Narrator] Water ran downhill.")).toContain("no-stage-directions");
    expect(check("(pause) Water ran downhill.")).toContain("no-stage-directions");
  });

  test("addressing the viewer is a breach the pack names explicitly", () => {
    expect(check("You might wonder how the water moved.")).toContain("no-second-person");
  });

  test("meta commentary about the task is a breach", () => {
    expect(check("Here is the narration for your video about aqueducts."))
      .toContain("no-meta");
  });

  test("a sentence beginning 'Certainly,' is the model answering a chat, not narrating", () => {
    expect(check("Certainly! Water ran downhill.")).toContain("no-meta");
  });
});

describe("the shot designer's own rules", () => {
  const check = (text: string) => breaches("shot-designer", text).map((b) => b.rule);

  test("a description of what is on screen passes", () => {
    expect(check("A stone channel on tall arches, low sun, wide framing.")).toEqual([]);
  });

  test("on-screen text is a breach — the pack forbids it by name", () => {
    expect(check('A title card reading "Rome, 52 AD" over stone arches'))
      .toContain("no-screen-text");
  });

  test("asking a picture for labels is a breach — FLUX draws them as gibberish", () => {
    // The three the owner saw in 'why the sky is blue' (run_mxkait9n).
    for (const ask of [
      "a rainbow spectrum, with each color labeled",
      "Close-up of a ruler with a spectrum line marked",
      "A diagram showing sunlight entering a cloud",
    ]) expect(check(ask)).toContain("no-screen-text");
  });

  test("dialogue is a breach", () => {
    expect(check('An engineer says "it must fall one foot in three hundred"'))
      .toContain("no-dialogue");
  });
});

describe("the rules themselves", () => {
  test("every pack this checks is a pack that exists", () => {
    for (const id of Object.keys(RULES)) {
      expect(`${id}: ${breaches(id, "plain text") instanceof Array}`).toBe(`${id}: true`);
    }
  });

  test("a pack with no rules yields nothing rather than throwing", () => {
    expect(breaches("no-such-agent", "anything")).toEqual([]);
  });

  test("a breach says WHICH text broke it, so a failure can be read", () => {
    const [b] = breaches("narrator", "## Heading\nprose");
    expect(b?.found).toContain("## Heading");
  });
});
