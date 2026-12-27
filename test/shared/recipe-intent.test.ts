import { describe, expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { recipeSaid } from "@shared/recipe-intent.ts";

/** What the chat understands about the recipe with no model (ADR 0045), read against the graph it would change. */
const painted = graphOf(await loadProfile("profiles/animated-3d.yaml"));
const base = graphOf(await loadProfile("profiles/base.yaml"));
const ops = (text: string, g = painted) => {
  const said = recipeSaid(text, g);
  return said?.kind === "ops" ? said.ops : said;
};

describe("settings", () => {
  test("the owner's own words: use 1 take", () => {
    expect(ops("use 1 take")).toEqual([{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }]);
    expect(ops("Use one take.")).toEqual([{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }]);
  });
  test("set a key to a value, as its own type", () => {
    expect(ops("set quality to preview")).toEqual([{ op: "set", provider: "sdcpp/minimax-h3", key: "quality", value: "preview" }]);
    expect(ops("set steps to 8", base)).toEqual([{ op: "set", provider: "mlx/flux2-klein", key: "steps", value: 8 }]);
  });
  test("a setting no node here has is not a recipe change", () => {
    expect(ops("use 3 bananas")).toBeUndefined();
    expect(ops("set mood to grim")).toBeUndefined();
  });
});

describe("nodes", () => {
  test("turn on upscale is the finish node", () => {
    expect(ops("turn on upscale")).toEqual([{ op: "on", node: "finish" }]);
    expect(ops("enable the finish")).toEqual([{ op: "on", node: "finish" }]);
  });
  test("off, both ways round", () => {
    expect(ops("turn off music")).toEqual([{ op: "off", node: "music" }]);
    expect(ops("switch the music off")).toEqual([{ op: "off", node: "music" }]);
    expect(ops("disable music")).toEqual([{ op: "off", node: "music" }]);
  });
  test("a tool by its short name, for a node by its everyday name", () => {
    expect(ops("use kokoro for the voice")).toEqual([{ op: "tool", node: "tts", tools: ["mlx/kokoro"] }]);
    expect(ops("use mlx/maya2 for tts")).toEqual([{ op: "tool", node: "tts", tools: ["mlx/maya2"] }]);
    expect(ops("use photoshop for the voice")).toBeUndefined();
  });
  test("wires", () => {
    expect(ops("cut music from compose")).toEqual([{ op: "unwire", from: "music", to: "compose" }]);
    expect(ops("wire music to compose")).toEqual([{ op: "wire", from: "music", to: "compose" }]);
  });
});

describe("recipes", () => {
  test("save and pick", () => {
    expect(recipeSaid("save this as one-take", painted)).toEqual({ kind: "save", id: "one-take" });
    expect(recipeSaid("save as one-take", painted)).toEqual({ kind: "save", id: "one-take" });
    expect(recipeSaid("use the mock recipe", painted)).toEqual({ kind: "base", id: "mock" });
  });
});

describe("what it leaves alone", () => {
  for (const text of ["make a video about Voyager 1", "make shot 2 seven seconds", "cut shot 4", "render it", "turn it up", "make it punchier", ""]) {
    test(`"${text}"`, () => expect(recipeSaid(text, painted)).toBeUndefined());
  }
});
