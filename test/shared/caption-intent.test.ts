import { describe, expect, test } from "bun:test";
import { captionsIn, uncaptioned, captionsBeside } from "@shared/caption-intent.ts";
import { routeIntent } from "@shared/intent.ts";
import { loadRecipe } from "@core/config/load.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { recipeSaid } from "@shared/recipe-intent.ts";
import { paintedIn } from "@shared/painted-intent.ts";
import { replyTo, type ChatContext } from "@api/chat-reply.ts";

/** Captions are drawn only when asked for (owner, 2026-12-27), and the asking needs no model. */
const film: ChatContext = { hasRun: true, runId: "run_a", shots: [{ id: "shot-0000", startMs: 0, durationMs: 4000, cues: ["hi"] }], busy: false, captions: "off" };

describe("captions, in the chat's words", () => {
  test.each([
    ["add captions", "on"], ["Add subtitles please", "on"], ["turn the captions on", "on"], ["captions on", "on"], ["show captions on the video", "on"],
    ["remove captions", "off"], ["no captions", "off"], ["remove the subtitles.", "off"], ["turn off captions", "off"], ["without captions", "off"], ["remove the text below", "off"],
  ] as const)("%s", (said, show) => {
    expect(captionsIn(said)).toBe(show);
    expect(routeIntent(said, { shots: film.shots, hasRun: true })).toEqual({ kind: "captions", show });
  });

  test.each(["change the caption of shot 2 to hello", "why are there no captions on shot 3", "add a caption to shot 1", "make a video about captions"])("%s is not that", (said) => {
    expect(captionsIn(said)).toBeUndefined();
  });

  test.each([
    ["make a reel about coffee with captions", "coffee"],
    ["make a captioned reel about coffee", "coffee"],
    ["make a reel about coffee, add captions", "coffee"],
    ["make a reel about coffee with captions and three images", "coffee"],
    ["make a 3D reel: Juno jumps into the foam pit while Pim cheers, with subtitles", "Juno jumps into the foam pit while Pim cheers"],
    ["make a talking scene about Juno and Pim, with captions please", "Juno and Pim"],
  ])("%s", (said, topic) => {
    const made = routeIntent(said, { shots: [], hasRun: false });
    expect(made).toMatchObject({ kind: "generate", captions: "on" });
    expect(made.kind === "generate" ? made.topic : "").toStartWith(topic);
    expect(made.kind === "generate" ? made.topic : "").not.toMatch(/caption|subtitle/iu);
  });

  test("a 3D reel is still a 3D reel when captions are asked for in the middle of it", () => {
    const said = "make a 3D reel about Juno jumping into the foam pit with captions in full quality";
    const made = routeIntent(said, { shots: [], hasRun: false });
    expect(paintedIn(uncaptioned(said), made.kind === "generate" ? made.topic : "", false)).toEqual({ topic: "Juno jumping into the foam pit", full: true });
  });

  test("a film about captions, or that says nothing of them, has none", () => {
    for (const said of ["make a video about the history of subtitles", "make a reel about coffee", "make a reel about coffee without captions"]) {
      const made = routeIntent(said, { shots: [], hasRun: false });
      expect(made.kind === "generate" ? made.captions ?? "off" : "").toBe("off");
    }
  });

  test("asked with the film, they are a setting of it and not its subject", () => {
    const at = (s: string) => routeIntent(s, { shots: [], hasRun: false });
    expect(at("make a video about Voyager 1 with captions")).toMatchObject({ kind: "generate", topic: "Voyager 1", captions: "on" });
    expect(at("make a short video with subtitles about Voyager 1, vertical")).toMatchObject({ topic: "Voyager 1", captions: "on" });
    expect(at("make a video about Voyager 1")).not.toHaveProperty("captions");
  });
});

test("the workflow, which reads a message first, does not take these words for one of its own nodes", async () => {
  const graph = graphOf(await loadRecipe("hybrid-fast"));
  for (const said of ["add captions", "remove captions", "no captions", "turn off captions", "make a reel about coffee with captions"]) expect(recipeSaid(said, graph)).toBeUndefined();
});

describe("what the chat does about it", () => {
  test("turns them on, on the film the chat stands on", () => {
    expect(replyTo("add captions", film)).toEqual({ kind: "captions", runId: "run_a", show: "on" });
  });
  test("renders nothing when they already are what was asked", () => {
    expect(replyTo("no captions", film)).toMatchObject({ kind: "refused", reason: expect.stringContaining("already") });
  });
  test("one render at a time", () => {
    expect(replyTo("add captions", { ...film, busy: true }).kind).toBe("refused");
  });
  test("with no film yet, says how to ask for them", () => {
    expect(replyTo("add captions", { hasRun: false, shots: [], busy: false })).toMatchObject({ kind: "refused", reason: expect.stringContaining("with captions") });
  });
  test("joined clips: text in a clip's own picture is not ours to remove", () => {
    const joined: ChatContext = { ...film, shots: [], footage: true };
    expect(replyTo("remove captions", joined)).toMatchObject({ kind: "refused", reason: expect.stringContaining("part of the picture") });
    expect(replyTo("remove captions", { ...joined, captions: "on" })).toMatchObject({ kind: "captions", show: "off" });
    expect(replyTo("add captions", { ...joined, captions: "off" })).toMatchObject({ kind: "captions", show: "on" });
    expect(replyTo("add captions", { ...joined, captions: "off", uncaptioned: "Nobody speaks." })).toEqual({ kind: "refused", reason: "Nobody speaks." });
  });
  test.each([
    ["join these with captions", "on", "join these"], ["join these, add captions", "on", "join these"],
    ["join these with a crossfade and captions", "on", "join these with a crossfade"], ["join these with captions and music", "on", "join these with music"],
    ["join these without captions", "off", "join these"], ["join these", undefined, "join these"],
  ] as const)("%p with clips", (said, captions, rest) => {
    expect(captionsBeside(said)).toEqual({ ...(captions === undefined ? {} : { captions }), rest });
  });
});
