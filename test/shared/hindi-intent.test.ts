import { describe, expect, test } from "bun:test";
import { routeIntent } from "@shared/intent.ts";
import { replyTo } from "@api/chat-reply.ts";

/**
 * A Hindi reel from the chat box (ADR 0032): the language is said in the sentence, not
 * set in a profile, and the owner's own narration rides along in quotes or as Devanagari.
 * qwen 7B writes poor Hindi, so the narration is the owner's, word for word.
 */
const noRun = { shots: [], hasRun: false };
const gen = (said: string) => {
  const i = routeIntent(said, noRun);
  if (i.kind !== "generate") throw new Error(`not generate: ${i.kind}`);
  return i;
};

const NARRATION = "एक चींटी पहाड़ नहीं हिला सकती। लेकिन एक टीम हिला सकती है।";

describe("the run's language, from the words", () => {
  test("'make a hindi reel about …' is a Hindi run about the topic", () => {
    const i = gen("make a hindi reel about tiny ants");
    expect(i.language).toBe("hi");
    expect(i.topic).toBe("tiny ants");
    expect(i.minutes).toBe(0.5);
  });

  test("written in Devanagari, and beside other modifiers", () => {
    expect(gen("make a हिंदी reel about ants").language).toBe("hi");
    const i = gen("make an animated hindi short about the monsoon");
    expect(i.language).toBe("hi");
    expect(i.animated).toBe(true);
  });

  test("a language named in the TOPIC is the subject, not the run's language", () => {
    expect(gen("make a video about the history of hindi").language).toBeUndefined();
  });

  test("nothing said: no language, the profile's stands", () => {
    expect(gen("make a reel about volcanoes").language).toBeUndefined();
  });
});

describe("the owner's narration, word for word", () => {
  test("quoted after 'with this narration:' — taken whole, the topic left clean", () => {
    const i = gen(`make a hindi reel about tiny ants pushing a boulder with this narration: "${NARRATION}"`);
    expect(i.narration).toBe(NARRATION);
    expect(i.topic).toBe("tiny ants pushing a boulder");
    expect(i.language).toBe("hi");
  });

  test("a narration over several lines, as it is pasted", () => {
    const i = gen(`make a reel about ants with this narration: "एक चींटी पहाड़ नहीं हिला सकती।\nलेकिन एक टीम हिला सकती है।"`);
    expect(i.narration).toBe("एक चींटी पहाड़ नहीं हिला सकती।\nलेकिन एक टीम हिला सकती है।");
    expect(i.topic).toBe("ants");
  });

  test("Devanagari narration without quotes makes the run Hindi by itself", () => {
    const i = gen(`make a reel about ants: ${NARRATION}`);
    expect(i.narration).toBe(NARRATION);
    expect(i.topic).toBe("ants");
    expect(i.language).toBe("hi");
  });

  test("works for English too, and an English narration says nothing about language", () => {
    const i = gen(`make a reel about rain with this narration: "It rained for a week. Then it stopped."`);
    expect(i.narration).toBe("It rained for a week. Then it stopped.");
    expect(i.topic).toBe("rain");
    expect(i.language).toBeUndefined();
  });

  test("a quoted title in the topic is NOT a narration", () => {
    const i = gen(`make a video about the song "Imagine"`);
    expect(i.narration).toBeUndefined();
    expect(i.topic).toBe(`the song "Imagine"`);
  });

  test("a Devanagari word in the topic with no sentence is the subject, not a narration", () => {
    expect(gen("make a video about हिंदी cinema").narration).toBeUndefined();
  });

  test("the chat reply carries both to the run", () => {
    const r = replyTo(`make a hindi reel about ants with this narration: "${NARRATION}"`, { ...noRun, busy: false });
    expect(r).toMatchObject({ kind: "generate", topic: "ants", narration: NARRATION, language: "hi" });
  });
});
