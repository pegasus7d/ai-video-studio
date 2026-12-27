import { describe, expect, test } from "bun:test";
import { loadProfile } from "@core/config/load.ts";
import { Profile } from "@core/config/profile.schema.ts";
import { applyOps, type RecipeOp } from "@core/recipe.ts";
import { checkNodes, checkRecipe } from "@core/recipe-check.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { inputsOfNode, nodeOf, nodesOf, orderNodes } from "@core/recipe-nodes.ts";
import { allStages } from "@core/registry.ts";

/** ADR 0049: a recipe can hold more than one node of a kind. Mock tools only. */
const START: RecipeOp[] = [{ op: "tool", node: "video", tools: ["mock/video"] }, { op: "tool", node: "finish", tools: ["mock/finish"] }];
const fold = async (ops: RecipeOp[]) => applyOps(await loadProfile("profiles/mock.yaml"), [...START, ...ops]);
const kept = async (ops: RecipeOp[]): Promise<Profile> => {
  const r = await fold(ops);
  if (!r.ok) throw new Error(r.message);
  return r.recipe;
};
const refusal = async (ops: RecipeOp[]): Promise<string> => {
  const r = await fold(ops);
  if (r.ok) throw new Error("expected a refusal");
  return r.message;
};
const reads = (r: Profile, id: string): string[] => inputsOfNode(r, nodeOf(r, id)!).map((i) => `${i.from.id} as ${i.as}`);

describe("a recipe without nodes", () => {
  test("is one node a kind, in the stages' own order, reading the stages' own inputs", async () => {
    const r = await loadProfile("profiles/mock.yaml");
    expect(nodesOf(r).map((n) => n.id)).toEqual(allStages().map((s) => s.kind));
    expect(nodesOf(r).every((n) => !n.added)).toBe(true);
    expect(reads(r, "finish")).toEqual(["beats as beats", "image as image", "video as video"]);
  });
});

describe("add-node", () => {
  test("a second Finish after Finish reads Finish's clips as the video, and the edit now reads the second", async () => {
    const r = await kept([{ op: "add-node", like: "finish" }]);
    expect(r.nodes?.["finish-2"]).toMatchObject({ kind: "finish", tools: ["mock/finish"] });
    expect(reads(r, "finish-2")).toEqual(["beats as beats", "image as image", "finish as video"]);
    expect(reads(r, "compose")).toContain("finish-2 as finish");
    expect(reads(r, "compose")).not.toContain("finish as finish");
    const order = orderNodes(r).map((n) => n.id);
    expect(order.indexOf("finish")).toBeLessThan(order.indexOf("finish-2"));
    expect(order.indexOf("finish-2")).toBeLessThan(order.indexOf("compose"));
  });
  test("a third goes after the second when asked to", async () => {
    const r = await kept([{ op: "add-node", like: "finish" }, { op: "add-node", like: "finish-2", after: "finish-2" }]);
    expect(reads(r, "finish-3")).toContain("finish-2 as video");
    expect(reads(r, "compose")).toContain("finish-3 as finish");
  });
  test("another Pictures stands beside the first with the same inputs, and nothing reads it until a wire says so", async () => {
    const r = await kept([{ op: "add-node", kind: "image" }]);
    expect(reads(r, "image-2")).toEqual(["beats as beats"]);
    expect(reads(r, "compose")).toContain("image as image");
    const wired = await kept([{ op: "add-node", kind: "image" }, { op: "wire", from: "image-2", to: "compose" }]);
    expect(reads(wired, "compose")).toContain("image-2 as image");
    expect(reads(wired, "compose")).not.toContain("image as image");
  });
  test("a node that cannot take what the one before it gives is refused in words", async () => {
    expect(await refusal([{ op: "add-node", kind: "finish", after: "script" }])).toMatch(/finish takes beats, image, video; script gives none of those/u);
  });
  test("a kind nobody registered, the studio's own code, and a taken name are refused", async () => {
    expect(await refusal([{ op: "add-node", kind: "paint" }])).toMatch(/no paint kind/u);
    expect(await refusal([{ op: "add-node", kind: "compose" }])).toMatch(/studio's own code/u);
    expect(await refusal([{ op: "add-node", kind: "image", id: "video" }])).toMatch(/video is taken/u);
  });
  test("a kind that is off and has several tools asks which", async () => {
    expect(await refusal([{ op: "add-node", kind: "music" }])).toMatch(/which tool/u);
  });
});

describe("an added node's own settings", () => {
  test("set with its node changes that node alone", async () => {
    const r = await kept([{ op: "add-node", like: "finish" }, { op: "set", node: "finish-2", provider: "mock/finish", key: "scale", value: 4 }]);
    expect(r.nodes?.["finish-2"]?.settings).toEqual({ scale: 4 });
    expect(r.providers["mock/finish"]).toBeUndefined();
    const g = graphOf(r);
    expect(g.nodes.find((n) => n.id === "finish-2")?.settings[0]?.values["scale"]).toBe(4);
    expect(g.nodes.find((n) => n.id === "finish")?.settings[0]?.values["scale"]).toBe(2);
  });
  test("a value its tool refuses is refused, and a tool that is not its own", async () => {
    expect(await refusal([{ op: "add-node", like: "finish" }, { op: "set", node: "finish-2", provider: "mock/finish", key: "scale", value: 99 }])).toMatch(/scale/u);
    expect(await refusal([{ op: "add-node", like: "finish" }, { op: "set", node: "finish-2", provider: "mock/tts", key: "sampleRate", value: 8000 }])).toMatch(/not finish-2's tool/u);
  });
  test("off, on and tool take its name", async () => {
    const off = await kept([{ op: "add-node", kind: "image" }, { op: "off", node: "image-2" }]);
    expect(off.nodes?.["image-2"]?.tools).toEqual(["none"]);
    const on = await kept([{ op: "add-node", kind: "image" }, { op: "tool", node: "image-2", tools: ["local/folder"] }]);
    expect(on.nodes?.["image-2"]?.tools).toEqual(["local/folder"]);
  });
});

describe("remove-node and rename", () => {
  test("removing a pass joins its readers back to what it read", async () => {
    const r = await kept([{ op: "add-node", like: "finish" }, { op: "remove-node", node: "finish-2" }]);
    expect(r.nodes).toBeUndefined();
    expect(reads(r, "compose")).toContain("finish as finish");
  });
  test("removing a copy sends its readers back to the first", async () => {
    const r = await kept([{ op: "add-node", kind: "image" }, { op: "wire", from: "image-2", to: "compose" }, { op: "remove-node", node: "image-2" }]);
    expect(reads(r, "compose")).toContain("image as image");
  });
  test("removing a node a recipe starts with switches it off, under the same check", async () => {
    const r = await kept([{ op: "remove-node", node: "finish" }]);
    expect(r.route["finish"]).toEqual(["none"]);
    expect(await refusal([{ op: "remove-node", node: "tts" }])).toMatch(/needs tts, which is off/u);
    expect(await refusal([{ op: "remove-node", node: "nope" }])).toMatch(/no nope node/u);
  });
  test("rename changes what a node is called and nothing a run is keyed by", async () => {
    const r = await kept([{ op: "add-node", like: "finish" }, { op: "rename", node: "finish-2", to: "Big" }]);
    expect(r.nodes?.["finish-2"]?.name).toBe("Big");
    expect(graphOf(r).nodes.find((n) => n.id === "finish-2")).toMatchObject({ kind: "finish", added: true, name: "Big" });
    expect(await refusal([{ op: "rename", node: "finish", to: "Big" }])).toMatch(/added/u);
  });
});

describe("a recipe written by hand is checked", () => {
  const hand = async () => Profile.parse(await kept([{ op: "add-node", like: "finish" }]));
  test("steps that feed each other are refused by name", async () => {
    const r = await hand();
    r.wires = { ...r.wires, finish: ["beats", "image", "finish-2"] };
    expect(checkRecipe(r)).toMatch(/feed each other: .*finish.*finish-2/u);
  });
  test("two wires into one input are refused", async () => {
    const r = await hand();
    r.wires = { ...r.wires, compose: [...(r.wires?.["compose"] ?? []), "finish"] };
    expect(checkRecipe(r)).toMatch(/compose takes one finish; it has/u);
  });
  test("a wire from a node that is not there, and a node of no kind", async () => {
    const r = await hand();
    r.wires = { ...r.wires, render: ["compost"] };
    expect(checkRecipe(r)).toMatch(/no compost node/u);
    const more = await hand();
    more.nodes = { ...more.nodes, extra: { kind: "paint", tools: ["none"], settings: {} } };
    expect(checkRecipe(more)).toMatch(/no paint kind/u);
  });
  test("the node-by-node check names added nodes and their settings", async () => {
    const r = await hand();
    r.nodes!["finish-2"]!.settings = { scale: 99 };
    const row = checkNodes(r).find((n) => n.node === "finish-2");
    expect(row?.problems.join(" ")).toMatch(/mock\/finish refuses scale/u);
  });
});
