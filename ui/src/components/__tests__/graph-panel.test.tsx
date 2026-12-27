import { afterEach, describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { GraphPanel } from "@/components/graph-panel";
import { EstimateTurn, FailedTurn, RecipeTurn } from "@/components/recipe-turn";
import { canWire } from "@/lib/graph-layout";
import type { RecipeNode, RecipeOp, RecipeView } from "@/lib/recipe-types";
import type { RunView } from "@/lib/types";

/** The pipeline as a graph beside the chat (ADR 0045): lit by the run, opened by a click, changed by hand. */
const node = (id: string, takes: string[], over: Partial<RecipeNode> = {}): RecipeNode =>
  ({ id, on: true, pure: false, tools: [`mock/${id}`], offered: [`mock/${id}`], settings: [], takes, ...over });
const view: RecipeView = {
  base: "animated-3d", edited: false,
  estimate: { units: 1.1, minutes: 50, ask: false, says: "about 1.1 units, 50 min on a Colab T4" },
  graph: {
    id: "animated-3d",
    nodes: [node("script", []), node("beats", ["script"]), node("stt", ["beats"]), node("music", ["beats"], { on: false, tools: [] }), node("compose", ["beats", "music"], { pure: true, tools: [] })],
    wires: [{ from: "script", to: "beats", optional: false }, { from: "beats", to: "compose", optional: true }],
  },
};
const stage = (name: string, status: "running" | "done") =>
  ({ stage: name, status, providerId: "", units: 2, reused: 0, completed: 1, notes: [], errors: [], startedAt: 0, endedAt: 12_000 });
const run: RunView = { runId: "run_a", startedAt: 0, status: "running", stages: [stage("script", "done"), stage("beats", "running")], outputs: [] };
const realFetch = globalThis.fetch;
const show = (over: Partial<Parameters<typeof GraphPanel>[0]> = {}) => {
  globalThis.fetch = (async () => new Response(JSON.stringify({ stage: "script", inputs: [], units: [{ unitId: "u", providerId: "p", durationMs: 1, reused: false, paths: ["artifacts/p/a.png"], words: [] }] }))) as unknown as typeof fetch;
  const calls: { ops: RecipeOp[][]; picked: string[]; saved: string[] } = { ops: [], picked: [], saved: [] };
  render(<div style={{ width: 900, height: 600 }}><GraphPanel view={view} recipes={["animated-3d", "mock"]} run={run}
    onOps={(o) => calls.ops.push(o)} onPick={(id) => calls.picked.push(id)} onSave={(id) => calls.saved.push(id)} {...over} /></div>);
  return calls;
};
afterEach(() => { globalThis.fetch = realFetch; });
const card = (id: string) => document.querySelector(`[data-step="${id}"]`)!;

describe("the workflow, simply", () => {
  test("only the steps this recipe uses, by their plain names: no helper, nothing that is off", () => {
    show();
    expect([...document.querySelectorAll("[data-step]")].map((c) => c.getAttribute("data-step"))).toEqual(["script", "beats", "compose"]);
    expect(card("script").textContent).toContain("Story");
    expect(card("compose").textContent).toContain("Edit");
    expect(document.querySelector(".react-flow")).toBeNull();
  });
  test("a card is its status in one line and one colour, and shows what the step made", async () => {
    show();
    expect(card("script").getAttribute("data-status")).toBe("done");
    expect(card("script").textContent).toContain("done · 12 s");
    expect(card("beats").getAttribute("data-status")).toBe("running");
    expect(card("compose").textContent).toContain("waiting");
    await waitFor(() => expect(card("script").querySelector("img")?.getAttribute("src")).toContain("a.png"));
    // No tool names on the cards: those are a click away.
    expect(card("script").textContent).not.toContain("mock/script");
  });
  test("a failed step is red and carries the chat's one line", async () => {
    globalThis.fetch = (async () => new Response(JSON.stringify({ node: "script", says: "The story could not be written." }))) as unknown as typeof fetch;
    const failed: RunView = { ...run, status: "failed", stages: [{ ...stage("script", "done"), status: "failed" }] };
    render(<GraphPanel view={view} recipes={[]} run={failed} onOps={() => undefined} onPick={() => undefined} onSave={() => undefined} />);
    await waitFor(() => expect(card("script").textContent).toContain("The story could not be written."));
    expect(card("script").getAttribute("data-status")).toBe("failed");
  });
  test("asked for one step, it opens there", () => {
    render(<GraphPanel view={view} recipes={[]} focus={{ runId: "r", step: "script" }} onOps={() => undefined} onPick={() => undefined} onSave={() => undefined} />);
    expect(card("script").getAttribute("aria-pressed")).toBe("true");
  });
  test("the header says which recipe this is and what a minute of film costs", () => {
    show();
    expect(screen.getByText(/about 1\.1 units/u)).toBeDefined();
    expect((screen.getByLabelText("recipe") as HTMLSelectElement).value).toBe("animated-3d");
  });
  test("a click opens the step: its tool in plain words, and its changes go up as ops", () => {
    const calls = show();
    fireEvent.click(card("script"));
    expect(screen.getByText("Story: script")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(calls.ops).toEqual([[{ op: "off", node: "script" }]]);
  });
  test("show all steps is the whole graph, where a step that is off can be found", () => {
    show();
    fireEvent.click(screen.getByLabelText(/show all steps/u));
    expect(document.querySelector(".react-flow")).not.toBeNull();
    expect(document.querySelector('[data-node="music"]')?.getAttribute("data-status")).toBe("off");
  });
  test("picking a recipe and saving one", () => {
    const calls = show();
    fireEvent.change(screen.getByLabelText("recipe"), { target: { value: "mock" } });
    fireEvent.change(screen.getByLabelText("save as"), { target: { value: "one-take" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(calls).toMatchObject({ picked: ["mock"], saved: ["one-take"] });
  });
});

describe("canWire", () => {
  test("only into a node that takes that input, and not twice", () => {
    expect(canWire(view.graph, "music", "compose")).toBe(true);
    expect(canWire(view.graph, "beats", "compose")).toBe(false);
    expect(canWire(view.graph, "script", "compose")).toBe(false);
    expect(canWire(view.graph, "compose", "compose")).toBe(false);
  });
});

describe("in the chat", () => {
  test("a hand edit reads as yours, a chat edit as the studio's", () => {
    render(<RecipeTurn by="hand" described={["sdcpp/minimax-h3: takes = 1"]} ops={[{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }]} about={[{ node: "video", was: 2 }]} units={7.7} />);
    expect(screen.getByText(/You changed the recipe/u)).toBeDefined();
    expect(screen.getByText("Video: 1 take (was 2) · next film about 7.7 units a minute")).toBeDefined();
  });
  test("a recipe picked or saved is said as it was", () => {
    render(<RecipeTurn by="hand" described={["now on the mock recipe"]} ops={[]} />);
    expect(screen.getByText("now on the mock recipe")).toBeDefined();
  });
  test("an estimate above three units waits for a yes", () => {
    let said = 0;
    render(<EstimateTurn says="about 4.6 units, 3 h 28 min on a Colab T4" onConfirm={() => { said += 1; }} />);
    expect(screen.getByText(/about 4\.6 units/u)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Run it" }));
    expect(said).toBe(1);
  });
  test("a failed film: the chat says what went wrong in one line and offers the fix", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      expect(url).toBe("/api/runs/run_f/diagnosis");
      return new Response(JSON.stringify({ node: "script", says: "The script node reads a script from a file, and this film has none.", fix: { says: "Let ollama/qwen write the script", ops: [] } }));
    }) as unknown as typeof fetch;
    let fixed = 0;
    render(<FailedTurn runId="run_f" onFix={() => { fixed += 1; }} />);
    await waitFor(() => expect(screen.getByText(/this film has none/u)).toBeDefined());
    fireEvent.click(screen.getByRole("button", { name: "Let Qwen write the script" }));
    expect(fixed).toBe(1);
    globalThis.fetch = real;
  });
  test("after a fix the card says what to do next", () => {
    render(<RecipeTurn by="chat" described={["script uses ollama/qwen"]} next="Ask for the film again to make it with this." />);
    expect(screen.getByText(/Ask for the film again/u)).toBeDefined();
  });
});

describe("adding a step by hand (ADR 0049)", () => {
  test("a + after a card offers another step like it, and sends the op", () => {
    const calls = show();
    fireEvent.click(screen.getByRole("button", { name: "Add a step after Shots" }));
    fireEvent.click(screen.getByRole("button", { name: "Another Shots step" }));
    expect(calls.ops).toEqual([[{ op: "add-node", like: "beats", after: "beats" }]]);
  });
  test("no + after a step the studio does itself: there is one of it", () => {
    show();
    expect(screen.queryByRole("button", { name: "Add a step after Edit" })).toBeNull();
  });
});

describe("dropping a ComfyUI workflow on a + (ADR 0049)", () => {
  test("the file and the card it was dropped after go up together", async () => {
    const dropped: Array<[string, string]> = [];
    show({ onWorkflow: (file, after) => { dropped.push([file.name, after]); } });
    fireEvent.click(screen.getByRole("button", { name: "Add a step after Shots" }));
    const file = new File(["{}"], "upscale.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText("A ComfyUI workflow file"), { target: { files: [file] } });
    await waitFor(() => expect(dropped).toEqual([["upscale.json", "beats"]]));
  });
  test("a refusal is shown even when no card is open", () => {
    show({ error: "this workflow needs a clip, and image gives a picture" });
    expect(screen.getByRole("alert").textContent).toBe("this workflow needs a clip, and image gives a picture");
  });
});
