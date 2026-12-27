import { afterEach, describe, expect, mock, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NodeInspector } from "@/components/node-inspector";
import type { RecipeNode, NodeTrace, RecipeOp } from "@/lib/recipe-types";
import type { StageView } from "@/lib/types";

/** Click a node: its settings to change, its logs, and its trace from the manifest (decision 6). */
const video: RecipeNode = {
  id: "video", on: true, pure: false, tools: ["sdcpp/minimax-h3"], offered: ["comfy/workflow", "sdcpp/minimax-h3"], takes: ["beats"],
  settings: [{
    provider: "sdcpp/minimax-h3", values: { takes: 2, quality: "final", preview: "352x608" },
    schema: { properties: { takes: { type: "integer", minimum: 1, maximum: 4 }, quality: { type: "string", enum: ["preview", "final"] }, preview: { type: "string" } } },
  }],
};
const stage: StageView = { stage: "video", status: "running", providerId: "sdcpp/minimax-h3", units: 4, reused: 0, completed: 1, notes: ["shot 2/4: preview"], errors: [] };
const trace: NodeTrace = {
  stage: "video", summary: { providerId: "sdcpp/minimax-h3", planned: 4, reused: 1, produced: 1, failed: 0, durationMs: 61_000 },
  inputs: [{ from: "beats", units: 1 }],
  units: [
    { unitId: "video-0000", providerId: "sdcpp/minimax-h3", durationMs: 61_000, reused: false, paths: ["artifacts/p/video-0000.mp4", "artifacts/p/video-0000.png", "artifacts/p/video-0000.wav"], words: [] },
    { unitId: "script-0000", providerId: "fixture", durationMs: 3, reused: true, paths: [], words: ["The Moon", "It has no air."] },
  ],
};
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const show = (over: Partial<Parameters<typeof NodeInspector>[0]> = {}) => {
  const ops: RecipeOp[][] = [];
  render(<NodeInspector node={video} onOps={(o) => { ops.push(o); }} {...over} />);
  return ops;
};

describe("settings", () => {
  test("a number is sent as a number when the field is left", () => {
    const ops = show();
    const takes = screen.getByLabelText("takes");
    fireEvent.change(takes, { target: { value: "1" } });
    fireEvent.blur(takes);
    expect(ops).toEqual([[{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }]]);
  });
  test("a choice is a list, and picking sends it at once", () => {
    const ops = show();
    fireEvent.change(screen.getByLabelText("quality"), { target: { value: "preview" } });
    expect(ops).toEqual([[{ op: "set", provider: "sdcpp/minimax-h3", key: "quality", value: "preview" }]]);
  });
  test("leaving a field as it was sends nothing", () => {
    const ops = show();
    fireEvent.blur(screen.getByLabelText("preview"));
    expect(ops).toEqual([]);
  });
  test("the tool is swapped from the tools this node takes", () => {
    const ops = show();
    fireEvent.change(screen.getByLabelText("tool"), { target: { value: "comfy/workflow" } });
    expect(ops).toEqual([[{ op: "tool", node: "video", tools: ["comfy/workflow"] }]]);
  });
  test("off and on", () => {
    const ops = show();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(ops).toEqual([[{ op: "off", node: "video" }]]);
  });
  test("a node that is off offers to come on, and has no settings to show", () => {
    const ops = show({ node: { ...video, on: false, tools: [], settings: [] } });
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(ops).toEqual([[{ op: "on", node: "video" }]]);
  });
  test("a refusal from the server is shown where the change was made", () => {
    show({ error: "sdcpp/minimax-h3 refuses takes=9: Too big" });
    expect(screen.getByRole("alert").textContent).toContain("refuses takes=9");
  });
});

describe("what the node made", () => {
  test("clips, pictures and sound to play, words to read, and its status, time and units", async () => {
    globalThis.fetch = mock(async (url: string) => {
      expect(url).toBe("/api/runs/run_a/trace?stage=video");
      return new Response(JSON.stringify(trace));
    }) as unknown as typeof fetch;
    show({ stage, runId: "run_a" });
    await waitFor(() => expect(document.querySelector("video")).not.toBeNull());
    expect(document.querySelector("video")?.getAttribute("src")).toBe("/api/file?path=artifacts%2Fp%2Fvideo-0000.mp4");
    expect(document.querySelector("img")?.getAttribute("src")).toContain("video-0000.png");
    expect(document.querySelector("audio")?.getAttribute("src")).toContain("video-0000.wav");
    expect(screen.getByText("It has no air.")).toBeDefined();
    expect(screen.getByText(/2 of 4 units, 1 reused · 61\.0s/u)).toBeDefined();
    expect(screen.getByText("1/4")).toBeDefined();
  });
  test("no log, no prompt and no JSON: those are the chat's to read", async () => {
    globalThis.fetch = mock(async () => new Response(JSON.stringify(trace))) as unknown as typeof fetch;
    show({ stage, runId: "run_a" });
    await waitFor(() => expect(document.querySelector("video")).not.toBeNull());
    expect(screen.queryByText("shot 2/4: preview")).toBeNull();
    expect(screen.queryByText("Log")).toBeNull();
    expect(document.querySelector("pre")).toBeNull();
  });
  test("no run in this thread yet: it says so instead of asking the server", () => {
    globalThis.fetch = mock(async () => { throw new Error("must not be called"); }) as unknown as typeof fetch;
    show();
    expect(screen.getByText(/No film has run/u)).toBeDefined();
  });
});

describe("plain words (owner, 2026-12-27: no tech labels)", () => {
  const film: RecipeNode = {
    id: "render", on: true, pure: false, tools: ["browser/hyperframes"], offered: ["browser/hyperframes", "ffmpeg/kenburns"], takes: ["compose"],
    settings: [{
      provider: "browser/hyperframes", values: { crf: 23, chrome: "" },
      schema: { properties: { crf: { type: "integer", minimum: 0, maximum: 51 }, chrome: { type: "string" } } },
      plain: { crf: { label: "Quality", help: "Lower = sharper and a bigger file." }, chrome: { label: "Browser to use", help: "Leave empty to use the Chrome already on this Mac." } },
    }],
  };
  test("a setting is its plain label with a line of help, and still sends its real key", () => {
    const ops = show({ node: film });
    expect(screen.getByText("Lower = sharper and a bigger file.")).toBeDefined();
    const quality = screen.getByLabelText("Quality");
    fireEvent.change(quality, { target: { value: "18" } });
    fireEvent.blur(quality);
    expect(ops).toEqual([[{ op: "set", provider: "browser/hyperframes", key: "crf", value: 18 }]]);
  });
  test("the real keys and the tool's id are only under show details", () => {
    show({ node: film });
    const details = screen.getByText("show details").closest("details")!;
    expect(details.textContent).toContain("Quality = crf");
    expect(details.textContent).toContain("browser/hyperframes");
    const outside = document.body.cloneNode(true) as HTMLElement;
    outside.querySelectorAll("details").forEach((d) => d.remove());
    expect(outside.textContent).not.toMatch(/crf|chrome\b|hyperframes/u);
  });
  test("a tool is offered by the name a person knows it by", () => {
    show({ node: film });
    expect(screen.getByRole("option", { name: "the browser renderer" })).toBeDefined();
  });
  test("an added node's setting is its own: the change carries the node", () => {
    const ops = show({ node: { ...video, id: "video-2", kind: "video", added: true } });
    fireEvent.change(screen.getByLabelText("quality"), { target: { value: "preview" } });
    expect(ops).toEqual([[{ op: "set", provider: "sdcpp/minimax-h3", key: "quality", value: "preview", node: "video-2" }]]);
  });
});

describe("a node of the recipe's own (ADR 0049)", () => {
  const second: RecipeNode = { ...video, id: "video-2", kind: "video", added: true };
  test("any step with a tool can be duplicated: a copy goes after it", () => {
    const ops = show();
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(ops).toEqual([[{ op: "add-node", like: "video", after: "video" }]]);
  });
  test("an added step can be removed and named; a step the recipe starts with cannot", () => {
    show();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByLabelText("Name")).toBeNull();
  });
  test("remove and rename send their ops", () => {
    const ops = show({ node: second, title: "Video 2" });
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    const name = screen.getByLabelText("Name");
    expect((name as HTMLInputElement).value).toBe("Video 2");
    fireEvent.change(name, { target: { value: "Upscale pass" } });
    fireEvent.blur(name);
    expect(ops).toEqual([[{ op: "remove-node", node: "video-2" }], [{ op: "rename", node: "video-2", to: "Upscale pass" }]]);
  });
});
