import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { createThread, messagesFor } from "@core/thread-store.ts";
import editRecipe from "@tools/edit_recipe.ts";
import readRecipe from "@tools/read_recipe.ts";

/** ADR 0045: a director changes a recipe through the same check the hand and the chat's words go through. */
const dir = mkdtempSync(join(tmpdir(), "recipe-tools-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const dbPath = join(dir, "m.db");
const db = createDb(dbPath);
const ctx = { caller: "director", busy: () => false, budget: budgetOf(0), dbPath };

describe("read_recipe", () => {
  test("the nodes with their tools and settings, the wires, and what it costs", async () => {
    const r = await runTool(readRecipe, { thread: createThread(db, "t") }, ctx);
    if (!r.ok) throw new Error(r.detail);
    expect(r.value.base).toBe("animated-3d");
    const video = r.value.nodes.find((n) => n.id === "video")!;
    expect(video).toMatchObject({ on: true, tools: ["sdcpp/minimax-h3"] });
    expect(video.settings["sdcpp/minimax-h3"]?.["takes"]).toBe(2);
    expect(video.offered).toContain("comfy/workflow");
    expect(r.value.wires).toContainEqual(["compose", "render"]);
    expect(r.value.estimate).toMatch(/units/u);
  });
});

describe("edit_recipe", () => {
  test("ops are kept in the thread under the caller's name", async () => {
    const thread = createThread(db, "t");
    const r = await runTool(editRecipe, { thread, ops: [{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }] }, ctx);
    if (!r.ok) throw new Error(r.detail);
    expect(r.value.described).toEqual(["sdcpp/minimax-h3: takes = 1"]);
    expect(JSON.parse(messagesFor(db, thread).at(-1)!.payload)).toMatchObject({ kind: "recipe", by: "director" });
  });
  test("a wrong wire is a refusal with the reason, and nothing is kept", async () => {
    const thread = createThread(db, "t");
    const r = await runTool(editRecipe, { thread, ops: [{ op: "wire", from: "tts", to: "render" }] }, ctx);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.detail).toMatch(/render takes compose/u);
    expect(messagesFor(db, thread)).toEqual([]);
  });
  test("more than three ops is refused by the schema", async () => {
    const op = { op: "off" as const, node: "music" };
    expect((await runTool(editRecipe, { thread: createThread(db, "t"), ops: [op, op, op, op] }, ctx)).ok).toBe(false);
  });
});
