import { describe, expect, test } from "bun:test";
import { compose, composeRetry, type PromptTemplate } from "@core/prompt.ts";

/**
 * A prompt is TWO things, and which is which is enforced here rather than left to
 * habit.
 *
 * The system instruction is the agent's standing character and the rules it is
 * judged against; it may interpolate only variables that are constant across a run.
 * The user message is this turn's data. A system instruction with turn data baked
 * into it cannot be compared between two runs — and comparing them is the whole
 * point, because three rounds of the same experiment scored 30%, 15% and 85% with
 * the model held constant and only the instruction changing.
 */
const template = (over: Partial<PromptTemplate> = {}): PromptTemplate => ({
  system: "You write narration in {{language}}.",
  user: "Topic: {{topic}}",
  variables: {
    language: { scope: "run", description: "ISO 639-1 of the video" },
    topic: { scope: "turn", description: "what the person asked for" },
  },
  ...over,
});

describe("compose", () => {
  test("fills both halves from their own scope", () => {
    const p = compose(template(), { run: { language: "en" }, turn: { topic: "Voyager 1" } });
    expect(p.system).toBe("You write narration in en.");
    expect(p.user).toBe("Topic: Voyager 1");
  });

  test("an unsupplied variable throws — it must never render the word undefined", () => {
    // A prompt containing the literal "undefined" produces a plausible, wrong video
    // and nothing anywhere says why.
    expect(() => compose(template(), { run: { language: "en" }, turn: {} }))
      .toThrow("topic");
  });

  test("a variable used but never declared throws, so the pack lists what it needs", () => {
    expect(() => compose(
      template({ user: "Topic: {{topic}} in {{style}}" }),
      { run: { language: "en" }, turn: { topic: "x" } },
    )).toThrow("style");
  });

  test("a turn variable in the system instruction is refused", () => {
    // This is the rule the whole design rests on: an instruction carrying this
    // turn's data is not an instruction, it is a message, and it can never be
    // compared between two runs.
    expect(() => compose(
      template({ system: "You write about {{topic}}." }),
      { run: { language: "en" }, turn: { topic: "x" } },
    )).toThrow(/system/i);
  });

  test("a run variable in the user message is allowed — repeating it is not a lie", () => {
    const p = compose(
      template({ user: "In {{language}}: {{topic}}" }),
      { run: { language: "en" }, turn: { topic: "x" } },
    );
    expect(p.user).toBe("In en: x");
  });

  test("a supplied variable nothing uses is not an error", () => {
    const p = compose(template(), { run: { language: "en" }, turn: { topic: "x", spare: "y" } });
    expect(p.user).toBe("Topic: x");
  });
});

describe("the hashes", () => {
  test("the instruction hash ignores this turn's data", () => {
    // Which is what makes it answer 'which instruction produced this video'.
    const a = compose(template(), { run: { language: "en" }, turn: { topic: "one" } });
    const b = compose(template(), { run: { language: "en" }, turn: { topic: "two" } });
    expect(a.instructionHash).toBe(b.instructionHash);
    expect(a.promptHash).not.toBe(b.promptHash);
  });

  test("changing one word of the instruction changes it", () => {
    const a = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    const b = compose(
      template({ system: "You write narration in {{language}}. Be brief." }),
      { run: { language: "en" }, turn: { topic: "x" } },
    );
    expect(a.instructionHash).not.toBe(b.instructionHash);
  });

  test("a run variable changing changes the instruction, because the rendered text did", () => {
    const a = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    const b = compose(template(), { run: { language: "bn" }, turn: { topic: "x" } });
    expect(a.instructionHash).not.toBe(b.instructionHash);
  });

  test("the prompt hash covers both halves, because that is what was sent", () => {
    const a = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    const b = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    expect(a.promptHash).toBe(b.promptHash);
  });
});

describe("composeRetry", () => {
  test("keeps the instruction and hands back the data with what was wrong", () => {
    // A 7B returns an empty outline often enough that retrying is normal, not
    // exceptional. The retry must show the rejected answer AND the reason, or it
    // is just the same call again.
    const first = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    const again = composeRetry(first, '{"sections":[]}', ["an outline needs at least 2 sections"]);
    expect(again.system).toBe(first.system);
    expect(again.instructionHash).toBe(first.instructionHash);
    expect(again.user).toContain("Topic: x");
    expect(again.user).toContain('{"sections":[]}');
    expect(again.user).toContain("at least 2 sections");
  });

  test("a retry is a different prompt, so it cannot be mistaken for the first call", () => {
    const first = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    expect(composeRetry(first, "{}", ["no"]).promptHash).not.toBe(first.promptHash);
  });

  test("retrying a retry stacks the reasons rather than losing the first", () => {
    const first = compose(template(), { run: { language: "en" }, turn: { topic: "x" } });
    const second = composeRetry(first, "{}", ["empty"]);
    const third = composeRetry(second, "[]", ["not an object"]);
    expect(third.user).toContain("empty");
    expect(third.user).toContain("not an object");
  });
});
