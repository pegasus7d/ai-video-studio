import { describe, expect, test } from "bun:test";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";
import { formatFor, shapeLabel } from "@shared/shape-intent.ts";

/**
 * The chat picks the video's SHAPE from the person's words, as it picks minutes.
 *
 * It did not: `formatId` was `body.format ?? "long"` and the UI never sends a format,
 * so "make a YouTube Short about black holes" rendered 16:9. Words decide first; the
 * model is asked only when they contradict each other; an explicit format still wins.
 */
const none: ChatContext = { hasRun: false, shots: [], busy: false };
const withRun: ChatContext = { hasRun: true, runId: "run_a", shots: [], busy: false };

const shapeOf = (said: string) => {
  const m = replyTo(said, none);
  if (m.kind !== "generate") throw new Error(`${said} -> ${m.kind}`);
  return { topic: m.topic, format: m.format };
};

describe("the shape, from the words before the topic", () => {
  test.each([
    ["make a YouTube Short about black holes", "short", "black holes"],
    ["make a short about volcanoes", "short", "volcanoes"],
    ["make three shorts about cats", "short", "cats"],
    ["make a reel about coffee", "short", "coffee"],
    ["make a tiktok about sourdough", "short", "sourdough"],
    ["make a vertical video about the moon", "short", "the moon"],
    ["make a portrait video about tides", "short", "tides"],
    ["make a 9:16 video about rain", "short", "rain"],
    ["make an instagram story about tea", "short", "tea"],
    ["make a vertical youtube video about bridges", "short", "bridges"],
    ["make a landscape video about deserts", "long", "deserts"],
    ["make a 16:9 video about trains", "long", "trains"],
    ["make a youtube video about chess", "long", "chess"],
    ["make a landscape short about owls", "long", "owls"],
    ["make a video about the ocean", "long", "the ocean"],
    // In the topic, the words are the subject, not the shape.
    ["make a video about vertical farming", "long", "vertical farming"],
    ["make a video about tiktok's algorithm", "long", "tiktok's algorithm"],
    // A trailing shape clause is the brief's, like "with three images".
    ["make a video about bees in 9:16", "short", "bees"],
    ["make a video about bees, landscape", "long", "bees"],
  ] as const)("%p -> %p", (said, format, topic) => {
    expect(shapeOf(said)).toEqual({ topic, format });
  });

  test("words that contradict each other are left to the model", () => {
    expect(shapeOf("make a vertical landscape video about kites").format).toBe("ask");
  });
});

describe("which format a run gets", () => {
  test("an explicit format in the request wins over the words", () => {
    expect(formatFor("long", "short")).toBe("long");
  });
  test("otherwise the words decide, and nothing said is 16:9", () => {
    expect(formatFor(undefined, "short")).toBe("short");
    expect(formatFor(undefined, "long")).toBe("long");
  });
});

describe("the reply says the shape, so the person can correct it", () => {
  test("in the words a person would use", () => {
    expect(shapeLabel("short")).toBe("9:16 vertical");
    expect(shapeLabel("long")).toBe("16:9 landscape");
  });
});

describe("an edit can change the shape", () => {
  test.each([
    ["make it vertical", "short"],
    ["make it a short", "short"],
    ["turn it into a reel", "short"],
    ["switch to 9:16", "short"],
    ["make it landscape", "long"],
    ["make it 16:9", "long"],
  ] as const)("%p re-renders as %p", (said, format) => {
    expect(replyTo(said, withRun)).toEqual({ kind: "reshape", runId: "run_a", format });
  });

  test("with no video there is nothing to reshape", () => {
    expect(replyTo("make it vertical", none).kind).not.toBe("reshape");
  });

  test("one render at a time", () => {
    expect(replyTo("make it vertical", { ...withRun, busy: true }).kind).toBe("refused");
  });
});
