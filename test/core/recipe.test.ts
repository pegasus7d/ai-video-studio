import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { loadProfile } from "@core/config/load.ts";
import { applyOps, type RecipeOp } from "@core/recipe.ts";
import { checkRecipe } from "@core/recipe-check.ts";
import { graphOf } from "@core/recipe-graph.ts";

const mock = () => loadProfile("profiles/mock.yaml");
const painted = () => loadProfile("profiles/animated-3d.yaml");
const fold = async (ops: RecipeOp[], base = mock()) => applyOps(await base, ops);
const refusal = async (ops: RecipeOp[], base = mock()) => {
  const r = await fold(ops, base);
  if (r.ok) throw new Error("expected a refusal");
  return r.message;
};

describe("every profile is a recipe", () => {
  for (const file of new Glob("profiles/*.yaml").scanSync(".")) {
    test(`${file} runs as it is: no node waits on an input that is off`, async () => {
      expect(checkRecipe(await loadProfile(file))).toBeUndefined();
    });
  }
});

describe("set", () => {
  test("changes one setting of one provider and leaves the base alone", async () => {
    const base = await painted();
    const r = applyOps(base, [{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }]);
    expect(r.ok && r.recipe.providers["sdcpp/minimax-h3"]?.["takes"]).toBe(1);
    expect(base.providers["sdcpp/minimax-h3"]?.["takes"]).toBe(2);
  });
  test("a value the provider's schema refuses is refused, with the key", async () => {
    expect(await refusal([{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 9 }], painted())).toMatch(/takes/u);
  });
  test("a setting the provider does not have is refused", async () => {
    expect(await refusal([{ op: "set", provider: "sdcpp/minimax-h3", key: "loudness", value: 1 }], painted())).toMatch(/loudness/u);
  });
  test("a provider nobody registered is refused", async () => {
    expect(await refusal([{ op: "set", provider: "mlx/nope", key: "a", value: 1 }])).toMatch(/mlx\/nope/u);
  });
});

describe("a ComfyUI workflow on a step (milestone 2)", () => {
  const comfy = async () => applyOps(await loadProfile("profiles/base.yaml"), [{ op: "tool", node: "video", tools: ["comfy/workflow", "none"] }]);
  const then = async (ops: RecipeOp[]) => { const b = await comfy(); if (!b.ok) throw new Error(b.message); return applyOps(b.recipe, ops); };
  test("a workflow of the wrong type for the step is refused when it is set", async () => {
    const r = await then([{ op: "set", provider: "comfy/workflow", key: "workflow", value: "test/fixtures/comfy/flat-ui.json" }]);
    expect(!r.ok && r.message).toMatch(/makes a picture.*needs one that makes a clip/u);
  });
  test("its slots are settings: set by name, checked by the workflow", async () => {
    const file = { op: "set" as const, provider: "comfy/workflow", key: "workflow", value: "test/fixtures/comfy/video_1char_api.json" };
    const ok = await then([file, { op: "set", provider: "comfy/workflow", key: "slots.seed", value: 9 }, { op: "set", provider: "comfy/workflow", key: "slots.style", value: "noir" }]);
    expect(ok.ok && ok.recipe.providers["comfy/workflow"]?.["slots"]).toEqual({ seed: 9, style: "noir" });
    const bad = await then([file, { op: "set", provider: "comfy/workflow", key: "slots.speed", value: 2 }]);
    expect(!bad.ok && bad.message).toMatch(/no slot called speed/u);
  });
});

describe("tool, off, on", () => {
  test("tool swaps a node's chain", async () => {
    const r = await fold([{ op: "tool", node: "tts", tools: ["mlx/kokoro", "mock/tts"] }]);
    expect(r.ok && r.recipe.route["tts"]).toEqual(["mlx/kokoro", "mock/tts"]);
  });
  test("a tool of another stage is refused, and the refusal lists what the node takes", async () => {
    expect(await refusal([{ op: "tool", node: "tts", tools: ["mlx/whisper-small"] }])).toMatch(/mlx\/kokoro/u);
  });
  test("off routes to none and on brings the chain back", async () => {
    const base = await loadProfile("profiles/base.yaml");
    const off = applyOps(base, [{ op: "off", node: "music" }]);
    expect(off.ok && off.recipe.route["music"]).toEqual(["none"]);
    const on = applyOps(base, [{ op: "off", node: "music" }, { op: "on", node: "music" }]);
    expect(on.ok && on.recipe.route["music"]).toEqual(base.route["music"]!);
  });
  test("on, for a node the recipe never routed, takes the node's only tool", async () => {
    const r = await fold([{ op: "on", node: "finish" }], painted());
    expect(r.ok && r.recipe.route["finish"]).toEqual(["comfy/finish"]);
  });
  test("on, with several tools to pick from, asks which", async () => {
    // Music, not matte: matte's only tool is a mock, and its refusal said "which" by accident ("needs ingest, which is off").
    expect(await refusal([{ op: "on", node: "music" }])).toMatch(/which tool for music/u);
  });
  test("on never picks a mock by itself: a node with nothing else has no tool yet", async () => {
    expect(await refusal([{ op: "on", node: "matte" }])).toMatch(/matte has no tool yet/u);
  });
  test("a node something needs cannot be switched off", async () => {
    expect(await refusal([{ op: "off", node: "beats" }])).toMatch(/needs/u);
  });
  test("a pure node has no tool to change", async () => {
    expect(await refusal([{ op: "off", node: "compose" }])).toMatch(/compose/u);
  });
});

describe("wires", () => {
  test("an optional input can be cut and put back", async () => {
    const cut = await fold([{ op: "unwire", from: "music", to: "compose" }]);
    expect(cut.ok && cut.recipe.wires?.["compose"]).not.toContain("music");
    expect(cut.ok && cut.recipe.wires?.["compose"]).toContain("tts");
    const back = await fold([{ op: "unwire", from: "music", to: "compose" }, { op: "wire", from: "music", to: "compose" }]);
    expect(back.ok && back.recipe.wires?.["compose"]).toContain("music");
  });
  test("a required input cannot be cut", async () => {
    expect(await refusal([{ op: "unwire", from: "compose", to: "render" }])).toMatch(/needs/u);
  });
  test("a wire of the wrong type is refused and says what the node takes", async () => {
    expect(await refusal([{ op: "wire", from: "tts", to: "render" }])).toMatch(/render takes compose/u);
  });
  test("nothing is kept when one op of several is refused", async () => {
    const r = await fold([{ op: "off", node: "music" }, { op: "wire", from: "tts", to: "render" }]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.at).toBe(1);
  });
});

describe("graphOf", () => {
  test("a node for every stage, lit or off, with its tool and what it could use", async () => {
    const g = graphOf(await painted());
    const video = g.nodes.find((n) => n.id === "video")!;
    expect(video.on).toBe(true);
    expect(video.tools).toEqual(["sdcpp/minimax-h3"]);
    expect(video.offered).toContain("comfy/workflow");
    expect(g.nodes.find((n) => n.id === "finish")!.on).toBe(false);
    expect(g.nodes.find((n) => n.id === "compose")!.pure).toBe(true);
  });
  test("a node's settings come with their values, defaults filled, and a schema to draw a form from", async () => {
    const s = graphOf(await painted()).nodes.find((n) => n.id === "video")!.settings[0]!;
    expect(s.provider).toBe("sdcpp/minimax-h3");
    expect(s.values["takes"]).toBe(2);
    expect(s.values["judgeProvider"]).toBe("ollama/qwen3-vl");
    expect(JSON.stringify(s.schema)).toContain("takes");
  });
  test("wires are the stages' own, minus the cut ones", async () => {
    const r = await fold([{ op: "unwire", from: "music", to: "compose" }]);
    const g = graphOf(r.ok ? r.recipe : await mock());
    expect(g.wires).toContainEqual({ from: "compose", to: "render", optional: false });
    expect(g.wires.some((w) => w.from === "music" && w.to === "compose")).toBe(false);
  });
});
