import { describe, expect, test } from "bun:test";
import { routeIntent } from "@shared/intent.ts";
import { paintedIn } from "@shared/painted-intent.ts";

/** Which requests become a painted film (ADR 0043), and at what quality: read off the words, before a GPU is paid for. */
const read = (said: string, pictures = false) => {
  const i = routeIntent(said, { shots: [], hasRun: false });
  if (i.kind !== "generate") throw new Error(`"${said}" is ${i.kind}`);
  return paintedIn(said, i.topic, pictures);
};

describe("paintedIn", () => {
  for (const said of ["make a 3D reel about Juno", "make a cartoon about Juno", "create a 20 second 3D animated reel about Juno", "make a cartoon reel: Juno jumps into the pit"]) {
    test(`"${said}" is painted`, () => { expect(read(said)).toMatchObject({ full: false }); });
  }
  test("animated is painted with pictures, and motion over stills without", () => {
    expect(read("make an animated reel about Juno", true)).toEqual({ topic: "Juno", full: false });
    expect(read("make an animated reel about Juno")).toBeUndefined();
  });
  test("motion graphics stay motion graphics, pictures or not", () => {
    expect(read("make a video with motion graphics about Everest", true)).toBeUndefined();
  });
  test("a word in the topic is the subject, not the style", () => {
    expect(read("make a video about the history of 3D cartoons", true)).toBeUndefined();
  });
  test("full quality only when asked for, and it leaves the topic", () => {
    expect(read("make a 3D reel about Juno in full quality")).toEqual({ topic: "Juno", full: true });
    expect(read("make a full quality 3D reel about Juno")).toEqual({ topic: "Juno", full: true });
    expect(read("make a 3D reel about the best quality of a friend")).toEqual({ topic: "the best quality of a friend", full: false });
  });
});
