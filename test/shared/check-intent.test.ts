import { describe, expect, test } from "bun:test";
import { routeIntent } from "@shared/intent.ts";

/**
 * "Check it" has to work in the box, not only in a terminal.
 *
 * The film check is the first thing here that scores its own output, and a
 * measurement nobody sees is worth nothing. The person watching the video is
 * in a chat window; the findings belong there.
 *
 * Deterministic, like everything else the router does: this is a verb, not a
 * judgement.
 */
const ctx = { shots: [{ id: "shot-0000", startMs: 0, durationMs: 4000, cues: ["a"] }], hasRun: true };

describe("asking what is wrong", () => {
  for (const said of [
    "/check", "check it", "review it", "what's wrong with it",
    "check the film", "how is it", "review this",
  ]) {
    test(`"${said}" asks for the check`, () => {
      expect(routeIntent(said, ctx).kind).toBe("check");
    });
  }
});

describe("not asking", () => {
  test("with no run there is nothing to check", () => {
    expect(routeIntent("check it", { shots: [], hasRun: false }).kind).toBe("unknown");
  });

  test("an edit that happens to contain the word is still an edit", () => {
    expect(routeIntent("cut shot 1", ctx).kind).toBe("edit");
  });

  test("asking to make something is not asking to check it", () => {
    expect(routeIntent("make a video about checking accounts", { shots: [], hasRun: false }).kind)
      .toBe("generate");
  });
});
