import { afterEach, describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NodeInspector } from "@/components/node-inspector";
import type { RecipeNode, RecipeOp } from "@/lib/recipe-types";

/** A ComfyUI workflow on a step (ADR 0045, milestone 2): its slots are the step's settings, and another can be dropped in. */
const video = (values: Record<string, unknown>): RecipeNode => ({
  id: "video", on: true, pure: false, tools: ["comfy/workflow"], offered: ["comfy/workflow"], takes: ["beats"],
  settings: [{ provider: "comfy/workflow", values, schema: { properties: { workflow: { type: "string" }, frames: { type: "integer" }, size: { type: "array" }, slots: { type: "object" } } } }],
});
const found = { inputs: [{ name: "ref_image_1", label: "REF IMAGE 1", type: "picture", default: "a.png" }], outputs: ["clip"],
  settings: [{ name: "seed", label: "Seed", type: "number", default: 103 }, { name: "this_shot", label: "THIS SHOT", type: "text", default: "x" }, { name: "turbo", label: "TURBO?", type: "boolean", default: true }] };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const asked: Array<{ url: string; body?: unknown }> = [];
const show = (values: Record<string, unknown>) => {
  asked.length = 0;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    asked.push({ url, ...(init?.body === undefined ? {} : { body: JSON.parse(String(init.body)) as unknown }) });
    return url === "/api/workflows" ? new Response(JSON.stringify({ path: "workflows/comfy/imported/mine.json" }), { status: 201 }) : new Response(JSON.stringify(found));
  }) as unknown as typeof fetch;
  const ops: RecipeOp[][] = [];
  render(<NodeInspector node={video(values)} onOps={(o) => { ops.push(o); }} />);
  return ops;
};

describe("a workflow's slots as settings", () => {
  test("found from the file the step names, with what it takes and makes; the node's own values over the file's", async () => {
    show({ workflow: "workflows/comfy/h3r-video.json", frames: 49, slots: { seed: 9 } });
    await waitFor(() => expect(screen.getByLabelText("seed")).toBeDefined());
    expect(asked[0]!.url).toBe("/api/workflows/slots?path=workflows%2Fcomfy%2Fh3r-video.json");
    expect((screen.getByLabelText("seed") as HTMLInputElement).value).toBe("9");
    expect((screen.getByLabelText("this_shot") as HTMLInputElement).value).toBe("x");
    expect(screen.getByText(/takes a picture · makes a clip/u)).toBeDefined();
  });
  test("changing one is a set op on that slot, typed", async () => {
    const ops = show({ workflow: "workflows/comfy/h3r-video.json" });
    await waitFor(() => expect(screen.getByLabelText("seed")).toBeDefined());
    const seed = screen.getByLabelText("seed");
    fireEvent.change(seed, { target: { value: "5" } });
    fireEvent.blur(seed);
    fireEvent.click(screen.getByLabelText("turbo"));
    expect(ops).toEqual([[{ op: "set", provider: "comfy/workflow", key: "slots.seed", value: 5 }], [{ op: "set", provider: "comfy/workflow", key: "slots.turbo", value: false }]]);
  });
  test("a setting that is a list or a set of values is not drawn as one text field", async () => {
    show({ workflow: "workflows/comfy/h3r-video.json", size: [832, 480], slots: {} });
    await waitFor(() => expect(screen.getByLabelText("seed")).toBeDefined());
    expect(screen.queryByLabelText("size")).toBeNull();
    expect(screen.queryByLabelText("slots")).toBeNull();
  });
  test("dropping a workflow file saves it as it is and names it on the step", async () => {
    const ops = show({ workflow: "workflows/comfy/h3r-video.json" });
    const file = new File([JSON.stringify({ "1": { class_type: "LoadVideo", inputs: {} } })], "Mine.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText("ComfyUI workflow file"), { target: { files: [file] } });
    await waitFor(() => expect(ops).toEqual([[{ op: "set", provider: "comfy/workflow", key: "workflow", value: "workflows/comfy/imported/mine.json" }]]));
    expect(asked.find((a) => a.url === "/api/workflows")?.body).toMatchObject({ name: "Mine.json", workflow: { "1": { class_type: "LoadVideo" } } });
  });
});
