import { describe, expect, test } from "bun:test";
import { layout, statusOf } from "@/lib/graph-layout";
import type { RecipeNode, RecipeGraph } from "@/lib/recipe-types";

const node = (id: string, takes: string[] = [], on = true): RecipeNode =>
  ({ id, on, pure: false, tools: [], offered: [], settings: [], takes });
const graph: RecipeGraph = {
  id: "g",
  nodes: [node("script"), node("beats", ["script"]), node("tts", ["beats"]), node("image", ["beats"]),
    node("compose", ["beats", "tts", "image", "music"]), node("music", ["tts"], false), node("render", ["compose"])],
  wires: [],
};

describe("layout", () => {
  const at = layout(graph);
  test("every input sits above the node that takes it", () => {
    for (const n of graph.nodes) for (const from of n.takes) expect(at.get(from)!.y).toBeLessThan(at.get(n.id)!.y);
  });
  test("the nodes that run are leftmost on their level, so the film's path is what the view fits", () => {
    expect(at.get("compose")!.x).toBe(0);
    expect(at.get("music")!.x).toBeGreaterThan(at.get("tts")!.x - 1);
  });
  test("no two nodes share a place", () => {
    const places = [...at.values()].map((p) => `${p.x},${p.y}`);
    expect(new Set(places).size).toBe(graph.nodes.length);
  });
  test("a cut wire does not move anything: columns come from what a node could take", () => {
    expect(layout({ ...graph, wires: [{ from: "compose", to: "render", optional: false }] })).toEqual(at);
  });
});

describe("statusOf", () => {
  const stage = { stage: "image", providerId: "", units: 0, reused: 0, completed: 0, notes: [], errors: [] };
  test("a node switched off is off, whatever the run says", () => {
    expect(statusOf(node("image", [], false), { ...stage, status: "skipped" })).toBe("off");
  });
  test("no run yet: waiting", () => expect(statusOf(node("image"), undefined)).toBe("pending"));
  test("done with nothing computed is reused", () => {
    expect(statusOf(node("image"), { ...stage, status: "done", reused: 4 })).toBe("reused");
    expect(statusOf(node("image"), { ...stage, status: "done", units: 4, completed: 4 })).toBe("done");
  });
  test("running and failed pass through", () => {
    expect(statusOf(node("image"), { ...stage, status: "running" })).toBe("running");
    expect(statusOf(node("image"), { ...stage, status: "failed" })).toBe("failed");
  });
});
