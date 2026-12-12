import { describe, expect, test } from "bun:test";
import { contextFor } from "@api/tool-context.ts";

/**
 * The server's half of a tool call.
 *
 * A tool says WHAT film it wants — topic, minutes, images. The caller says how work
 * starts here: which fixture dir, which stages, and the things only this request
 * knows — the conversation the attachments came from, and any explicit profile the
 * body asked for. Keeping that split is what lets the same `generate` tool be driven
 * by the chat, by the CLI, and later by a director, without any of them teaching the
 * tool about the others.
 */
const started: Array<Record<string, unknown>> = [];
const fakeSpawn = (o: unknown): void => { started.push(o as Record<string, unknown>); };
const fakeSubmit = async (fromRun: string, _e: unknown, atNode?: string) => {
  started.push({ fromRun, atNode });
  return { status: 202, body: { runId: "run_redo" } as Record<string, unknown> };
};

describe("what the server adds to a tool's brief", () => {
  test("a run id is minted here, and handed back to the tool", async () => {
    started.length = 0;
    const ctx = contextFor({ caller: "chat", spawnWith: fakeSpawn });
    const runId = await ctx.spawn?.({ kind: "generate", topic: "lighthouses" });
    expect(runId).toMatch(/^run_/u);
    expect(started[0]?.["runId"]).toBe(runId);
  });

  test("the conversation's attachments travel with the run", async () => {
    started.length = 0;
    const ctx = contextFor({
      caller: "chat", spawnWith: fakeSpawn,
      threadId: "thr_1", attachments: ["face.png"],
    });
    await ctx.spawn?.({ kind: "generate", topic: "x" });
    expect(started[0]).toMatchObject({ threadId: "thr_1", attachments: ["face.png"] });
  });

  test("a profile named in the request beats the one the words chose", async () => {
    started.length = 0;
    const ctx = contextFor({ caller: "chat", spawnWith: fakeSpawn, profileId: "mock" });
    await ctx.spawn?.({ kind: "generate", topic: "x", profileId: "fast-animated" });
    expect(started[0]?.["profileId"]).toBe("mock");
  });

  test("with nothing overriding it, the tool's own choice stands", async () => {
    started.length = 0;
    const ctx = contextFor({ caller: "chat", spawnWith: fakeSpawn });
    await ctx.spawn?.({ kind: "generate", topic: "x", profileId: "fast-animated" });
    expect(started[0]?.["profileId"]).toBe("fast-animated");
  });

  test("the caller is carried through, so the trace says who staged an edit", () => {
    const ctx = contextFor({ caller: "editor-agent", spawnWith: fakeSpawn });
    expect(ctx.caller).toBe("editor-agent");
  });

  test("a re-render folds the edit path rather than spawning a fresh run", async () => {
    started.length = 0;
    const ctx = contextFor({ caller: "chat", spawnWith: fakeSpawn, submitWith: fakeSubmit });
    await ctx.spawn?.({ kind: "render", fromRun: "run_old", atNode: "node_1" });
    expect(started[0]).toMatchObject({ fromRun: "run_old", atNode: "node_1" });
  });
});

describe("the budget the server hands a caller", () => {
  test("a person in the chat box gets one render per message, not a loop's worth", () => {
    const ctx = contextFor({ caller: "chat", spawnWith: fakeSpawn });
    expect(ctx.budget.left()).toBe(1);
  });

  test("a director is given its own, larger, bounded allowance", () => {
    const ctx = contextFor({ caller: "editor", spawnWith: fakeSpawn, budget: 2 });
    expect(ctx.budget.left()).toBe(2);
  });
});

describe("measuring a footage film", () => {
  test("`analyze` reruns the film's own clips and project under the track profile", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { createDb } = await import("@core/db/client.ts");
    const { putRun } = await import("@core/manifest.ts");
    const dbPath = join(mkdtempSync(join(tmpdir(), "ctx-")), "m.db");
    putRun(createDb(dbPath), {
      runId: "run_f", projectId: "proj_f", profileId: "footage", formatId: "vertical",
      topic: "", sources: "", targetMinutes: 1, seed: 0, fixtureDir: "/clips/beach", edits: "{}", startedAt: new Date(),
    });
    started.length = 0;
    const ctx = contextFor({ caller: "chat", spawnWith: fakeSpawn, dbPath });
    await ctx.spawn?.({ kind: "analyze", fromRun: "run_f" });
    expect(started[0]).toMatchObject({ profileId: "track", fixtureDir: "/clips/beach", projectId: "proj_f", formatId: "vertical" });
    await expect(ctx.spawn?.({ kind: "analyze", fromRun: "run_nope" })).rejects.toThrow("no run run_nope");
  });
});
