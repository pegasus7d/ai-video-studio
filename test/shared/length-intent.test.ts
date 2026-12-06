import { describe, expect, test } from "bun:test";
import { routeIntent } from "@shared/intent.ts";

/**
 * How long the video should be, said in the sentence that asks for it.
 *
 * The chat defaulted to four minutes, which is fourteen beats, which is fourteen
 * FLUX images at about eighty seconds each: nineteen minutes of GPU before anyone
 * can look at anything. That is a bad way to test a change to the renderer, and
 * the fix is not a settings panel — this product has one text box, so the length
 * belongs in the sentence.
 *
 * Minutes, because that is what the pipeline takes, but people say both.
 */
const ctx = { shots: [], hasRun: false };
const minutesOf = (said: string): number | undefined => {
  const i = routeIntent(said, ctx);
  return i.kind === "generate" ? i.minutes : undefined;
};

describe("a length in the request", () => {
  test("seconds", () => {
    expect(minutesOf("make a 10 second video about lighthouses")).toBeCloseTo(10 / 60, 4);
  });

  test("minutes", () => {
    expect(minutesOf("make a 2 minute video about lighthouses")).toBe(2);
  });

  test("written out, because people type words", () => {
    expect(minutesOf("make a thirty second video about lighthouses")).toBeCloseTo(0.5, 4);
  });

  test("with the animated word in front of it", () => {
    const i = routeIntent("make a 20 second animated video about lighthouses", ctx);
    expect(i.kind === "generate" ? i.minutes : undefined).toBeCloseTo(1 / 3, 4);
    expect(i.kind === "generate" ? i.animated : false).toBe(true);
  });

  test("the length leaves the topic, which is the subject and not the runtime", () => {
    const i = routeIntent("make a 10 second video about lighthouses", ctx);
    expect(i.kind === "generate" ? i.topic : "").toBe("lighthouses");
  });

  test("a length inside the topic is left alone", () => {
    // "the 10 second rule" is a subject, not a duration.
    const i = routeIntent("make a video about the 10 second rule", ctx);
    expect(i.kind === "generate" ? i.topic : "").toBe("the 10 second rule");
    expect(i.kind === "generate" ? i.minutes : "unset").toBeUndefined();
  });
});

describe("no length in the request", () => {
  test("leaves it unset, so the caller keeps its own default", () => {
    expect(minutesOf("make a video about lighthouses")).toBeUndefined();
  });

  test("a short is a short, since that word already means something here", () => {
    expect(minutesOf("make a short about lighthouses")).toBeCloseTo(0.5, 4);
  });
});

describe("how many images", () => {
  /**
   * A beat is one image, so the count of images is the count of beats. Said in
   * the sentence, like everything else here: "a ten second reel with three
   * images" is a whole brief, and it is also the smallest useful test of a
   * change to the renderer — three images instead of fourteen is four minutes of
   * GPU instead of nineteen.
   */
  const imagesOf = (said: string): number | undefined => {
    const i = routeIntent(said, ctx);
    return i.kind === "generate" ? i.images : undefined;
  };

  test("counted in words or digits", () => {
    expect(imagesOf("make a 10 second reel with three images about lighthouses")).toBe(3);
    expect(imagesOf("make a video with 5 images about lighthouses")).toBe(5);
  });

  test("shots, scenes and pictures mean the same thing", () => {
    for (const word of ["shots", "scenes", "pictures", "images"]) {
      expect(imagesOf(`make a video with two ${word} about lighthouses`)).toBe(2);
    }
  });

  test("said after the topic, which is where people put it", () => {
    const i = routeIntent("make a 10 second reel about lighthouses with three images", ctx);
    expect(i.kind === "generate" ? i.images : undefined).toBe(3);
    expect(i.kind === "generate" ? i.topic : "").toBe("lighthouses");
  });

  test("reel is a video, and a short one", () => {
    const i = routeIntent("make a reel about lighthouses", ctx);
    expect(i.kind).toBe("generate");
    expect(i.kind === "generate" ? i.topic : "").toBe("lighthouses");
  });

  test("unsaid is unset, never a guess", () => {
    expect(imagesOf("make a video about lighthouses")).toBeUndefined();
  });

  test("a count inside the subject is not a brief", () => {
    const i = routeIntent("make a video about the three gorges dam", ctx);
    expect(i.kind === "generate" ? i.images : "unset").toBeUndefined();
    expect(i.kind === "generate" ? i.topic : "").toBe("the three gorges dam");
  });
});
