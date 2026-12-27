import { describe, expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { applyOps } from "@core/recipe.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { recipeSaid } from "@shared/recipe-intent.ts";

/** What the chat understands about the recipe with no model (ADR 0045), read against the graph it would change. */
const painted = graphOf(await loadProfile("profiles/animated-3d.yaml"));
const base = graphOf(await loadProfile("profiles/base.yaml"));
const base0 = await loadProfile("profiles/mock.yaml");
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

describe("nodes a recipe adds (ADR 0049)", () => {
  const two = (() => {
    const r = applyOps(base0, [{ op: "tool", node: "video", tools: ["mock/video"] }, { op: "tool", node: "finish", tools: ["mock/finish"] }, { op: "add-node", like: "finish" }, { op: "rename", node: "finish-2", to: "Big pass" }]);
    if (!r.ok) throw new Error(r.message);
    return graphOf(r.recipe);
  })();
  test("add another step of a kind, by its everyday name", () => {
    expect(ops("add another finish step", two)).toEqual([{ op: "add-node", like: "finish-2", after: "finish-2" }]);
    expect(ops("add a second video step", two)).toEqual([{ op: "add-node", like: "video", after: "video" }]);
    expect(ops("add another pictures step", two)).toEqual([{ op: "add-node", like: "image", after: "image" }]);
    expect(ops("duplicate the finish step", two)).toEqual([{ op: "add-node", like: "finish", after: "finish" }]);
  });
  test("after a step that is named, and with a tool that is named", () => {
    expect(ops("add a finish step after video", two)).toEqual([{ op: "add-node", kind: "finish", after: "video" }]);
    expect(ops("add a second voices step that uses kokoro", two)).toEqual([{ op: "add-node", like: "tts", after: "tts", tools: ["mlx/kokoro"] }]);
  });
  test("an added step is named by its number, its order or the name it was given", () => {
    for (const said of ["remove finish 2", "remove the second finish step", "delete the big pass step", "remove big pass"]) {
      expect(ops(said, two)).toEqual([{ op: "remove-node", node: "finish-2" }]);
    }
    expect(ops("turn off the second finish", two)).toEqual([{ op: "off", node: "finish-2" }]);
    expect(ops("wire finish 2 to compose", two)).toEqual([{ op: "wire", from: "finish-2", to: "compose" }]);
  });
  test("rename", () => {
    expect(ops("rename finish 2 to Sharper", two)).toEqual([{ op: "rename", node: "finish-2", to: "Sharper" }]);
    expect(ops("call the second finish step Sharper", two)).toEqual([{ op: "rename", node: "finish-2", to: "Sharper" }]);
  });
  test("a step that is not there is not a recipe change", () => {
    expect(ops("remove the third finish step", two)).toBeUndefined();
    expect(ops("add another banana step", two)).toBeUndefined();
  });
  test("a setting said after a step's name is that step's own", () => {
    expect(ops("set scale to 4 on finish 2", two)).toEqual([{ op: "set", provider: "mock/finish", key: "scale", value: 4, node: "finish-2" }]);
  });
});

describe("a workflow as a step, in words (ADR 0049)", () => {
  const two = (() => {
    const r = applyOps(base0, [{ op: "tool", node: "video", tools: ["mock/video"] }]);
    if (!r.ok) throw new Error(r.message);
    return graphOf(r.recipe);
  })();
  const upscale = { op: "add-node" as const, kind: "finish", after: "video", tools: ["comfy/finish"], settings: { upscale: "workflows/comfy/h3r-upscale.json", look: false }, name: "h3r upscale" };
  test("the owner's own words: add a second video step that uses the upscale workflow", () => {
    expect(ops("add a second video step that uses the upscale workflow", two)).toEqual([upscale]);
  });
  test("add the workflow after a step", () => {
    expect(ops("add the upscale workflow after video", two)).toEqual([upscale]);
    expect(ops("put the relayvsr workflow after the video step", two)).toMatchObject([{ kind: "finish", after: "video", name: "relayvsr x2" }]);
  });
  test("a workflow nobody has is said, not guessed", () => {
    expect(recipeSaid("add the banana workflow after video", two)).toEqual({ kind: "refused", reason: "there is no workflow called banana; drop its file on a + in the workflow panel first" });
  });
});
