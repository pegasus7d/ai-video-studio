import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editNodesFor } from "@core/edit-store.ts";
import { createDb } from "@core/db/client.ts";
import { budgetOf, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import proposeEdit from "@tools/propose_edit.ts";

/**
 * Staging an edit, as a tool rather than a branch inside the chat route.
 *
 * The validation is the point. A director's ops reach `checkOp` before a row exists,
 * so a refusal is something the caller reads and retries from — round three of the
 * ops eval turned on exactly this: a model told WHY an op was refused is a different
 * model from one handed a stack trace.
 */
// createDb migrates on open, so this is a fresh, migrated manifest of our own.
const dbPath = join(mkdtempSync(join(tmpdir(), "edits-")), "m.db");
createDb(dbPath);

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  caller: "test", busy: () => false, budget: budgetOf(2), dbPath, ...over,
});

const facts = [
  { id: "shot-0000", startMs: 0, durationMs: 6000, cues: ["the", "rain", "shot"] },
  { id: "shot-0001", startMs: 6000, durationMs: 5000, cues: ["and", "then"] },
];

const call = (args: unknown, over: Partial<ToolContext> = {}) =>
  runTool(proposeEdit as never, args as never, ctx(over));

describe("what reaches the history", () => {
  test("a legal op is staged and comes back described in words", async () => {
    const res = await call({
      run: "run_test", facts,
      ops: [{ op: "retime", shot: "shot-0000", seconds: 8 }],
      instruction: "let the rain shot breathe",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const v = res.value as { nodes: Array<{ id: string }>; described: string[] };
    expect(v.nodes).toHaveLength(1);
    expect(v.described[0]).toContain("1");
  });

  test("an op the vocabulary refuses stages NOTHING, and says which one and why", async () => {
    const res = await call({
      run: "run_test", facts,
      ops: [
        { op: "retime", shot: "shot-0000", seconds: 8 },
        { op: "retime", shot: "shot-0001", seconds: 0.01 },
      ],
      instruction: "tighten it",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.detail).toContain("shot-0001");
  });

  test("a shot that does not exist is refused by name", async () => {
    const res = await call({
      run: "run_test", facts,
      ops: [{ op: "retime", shot: "shot-0099", seconds: 8 }],
      instruction: "x",
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.detail).toContain("shot-0099");
  });
});

describe("one edit on two films", () => {
  const stage = (run: string) => call({ run, facts, ops: [{ op: "retime", shot: "shot-0000", seconds: 9 }], instruction: "x" });
  test("is in the history of both: the second film's was dropped, and its render said “no edit node”", async () => {
    for (const run of ["run_one", "run_two", "run_two"]) expect((await stage(run)).ok).toBe(true);
    expect(["run_one", "run_two"].map((run) => editNodesFor(createDb(dbPath), run).length)).toEqual([1, 1]);
  });
});

describe("the limits that stop a shotgun", () => {
  /**
   * Round one of the ops eval: asked to "make it punchier", the 7B returned ELEVEN
   * ops — one per shot — and not one was valid. The schema has to make that
   * inexpressible; a sentence asking for restraint did not.
   */
  test("more than three ops is refused before any of them is checked", async () => {
    const many = Array.from({ length: 4 }, (_, i) => ({
      op: "retime", shot: `shot-000${i % 2}`, seconds: 7,
    }));
    const res = await call({ run: "run_test", facts, ops: many, instruction: "punchier" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("bad-input");
  });

  test("zero ops is refused: a director that proposes nothing has not acted", async () => {
    const res = await call({ run: "run_test", facts, ops: [], instruction: "punchier" });
    expect(res.ok).toBe(false);
  });
});

describe("who is on record as the author", () => {
  test("the caller is written as the evidence, not a constant", async () => {
    const res = await call(
      { run: "run_test", facts, ops: [{ op: "cut", shot: "shot-0001" }], instruction: "drop it" },
      { caller: "editor-agent" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect((res.value as { evidence: string }).evidence).toBe("editor-agent");
  });

  test("staging is free, so it never touches the budget", async () => {
    const shared = ctx({ budget: budgetOf(0) });
    const res = await runTool(proposeEdit as never, {
      run: "run_test", facts,
      ops: [{ op: "cut", shot: "shot-0001" }], instruction: "x",
    } as never, shared);
    expect(res.ok).toBe(true);
  });
});
