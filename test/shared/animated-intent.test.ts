import { describe, expect, test } from "bun:test";
import { routeIntent } from "@shared/intent.ts";

/**
 * "Make an ANIMATED video about X" is a different pipeline, chosen by the words.
 *
 * Both renderers stay: ffmpeg composites stills with a Ken Burns move and burned
 * captions, in roughly real time; the browser draws the frames, which costs about
 * a second per second of video and buys everything the web can do. Neither is
 * better, so the person picks — and picks by saying it, since this product has one
 * text box.
 *
 * Deterministic, like the rest of the router: a word list, no model. Getting this
 * wrong costs a twenty-minute render, so it only fires on words that mean motion
 * and nothing else.
 */
const ctx = { shots: [], hasRun: false };

describe("asking for animation", () => {
  for (const said of [
    "make an animated video about the Antikythera mechanism",
    "create an animation about Voyager 1",
    "make a video with motion graphics about Everest",
    "generate a moving video about the deep sea",
    "make a kinetic video about jazz",
  ]) {
    test(`"${said.slice(0, 34)}…" is animated`, () => {
      const i = routeIntent(said, ctx);
      expect(i.kind).toBe("generate");
      expect(i.kind === "generate" ? i.animated : false).toBe(true);
    });
  }

  test("the topic loses the word, because the subject is not the style", () => {
    // "an animated video about X" must not produce a film about "animated X".
    const i = routeIntent("make an animated video about the Antikythera mechanism", ctx);
    expect(i.kind === "generate" ? i.topic : "").toBe("the Antikythera mechanism");
  });

  test("animation named inside the topic still animates and still keeps the subject", () => {
    const i = routeIntent("make a video about the history of animation", ctx);
    expect(i.kind === "generate" ? i.topic : "").toBe("the history of animation");
  });
});

describe("not asking for animation", () => {
  for (const said of [
    "make a video about the Antikythera mechanism",
    "create a documentary about Everest",
    "make a short about the deep sea",
  ]) {
    test(`"${said.slice(0, 30)}…" is stills`, () => {
      const i = routeIntent(said, ctx);
      expect(i.kind).toBe("generate");
      expect(i.kind === "generate" ? i.animated : true).toBe(false);
    });
  }

  test("a still video is the default, because it is the one that renders in minutes", () => {
    const i = routeIntent("make a video about jazz", ctx);
    expect(i.kind === "generate" ? i.animated : true).toBe(false);
  });
});
