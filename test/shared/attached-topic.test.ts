import { describe, expect, test } from "bun:test";
import { routeIntent } from "@shared/intent.ts";

/**
 * "...about how a rocket reaches orbit using these images" made a film titled
 * "how a rocket reaches orbit using" (run_mxkcsqwb): the phrase that points at
 * the attachments is about the brief, not the subject, and it went into the
 * script prompt and the thread title.
 */
const noRun = { shots: [], hasRun: false };
const topicOf = (said: string): string | undefined => {
  const intent = routeIntent(said, noRun);
  return intent.kind === "generate" ? intent.topic : undefined;
};

const CASES: ReadonlyArray<readonly [string, string]> = [
  ["make a 1 minute animated video about how a rocket reaches orbit using these images", "how a rocket reaches orbit"],
  ["make a video about volcanoes using these photos", "volcanoes"],
  ["make a video about my trip to Goa with these pictures", "my trip to Goa"],
  ["make a video about our wedding from my images", "our wedding"],
  ["make a video about the moon landing using the attached images", "the moon landing"],
  ["make a video about Paris, using my photos", "Paris"],
  ["make a video about cats with the images I uploaded", "cats"],
  ["make a video about cats using these", "cats"],
  // Not attachment phrases: the subject keeps them.
  ["make a video about using photos as evidence", "using photos as evidence"],
  ["make a video about the history of photography", "the history of photography"],
  ["make a video about painting with these colours", "painting with these colours"],
];

describe("attachment phrases are not part of the topic", () => {
  for (const [said, want] of CASES) {
    test(said, () => expect(topicOf(said)).toBe(want));
  }

  test("a count after the phrase still counts", () => {
    const intent = routeIntent("make a video about rockets using these images with 8 images", noRun);
    expect(intent).toMatchObject({ kind: "generate", topic: "rockets", images: 8 });
  });
});
