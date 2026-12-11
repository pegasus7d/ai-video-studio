import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runById } from "@core/manifest.ts";
import { putToolCall, toolCallsForRun } from "@core/tool-log.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { runPipeline } from "@pipeline/run.ts";
import { argvForRedo } from "@api/render-command.ts";
import proposeEdit from "@tools/propose_edit.ts";

/**
 * A run's lineage: the turn that asked for it, the edit it rendered, the run it came from.
 *
 * Every link existed in memory and none was written down. A director turn's calls were
 * filed by turn only, an edit node did not say which turn staged it, and a re-render
 * did not say what it re-rendered — so "why does this run exist" had no answer once
 * the server that knew it restarted. ADR 0010: if it is not a column it did not happen.
 */
const dir = mkdtempSync(join(tmpdir(), "lineage-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fresh = (name: string) => createDb(join(dir, `${name}.db`));

describe("a tool call knows which run it concerns", () => {
  const call = (args: unknown, result?: unknown) => ({
    turnId: "turn_1", seq: 0, tool: "x", caller: "editor", args, ok: result !== undefined,
    ...(result === undefined ? { code: "failed", detail: "no" } : { result }), durationMs: 1,
  });

  test("the run it was pointed at", () => {
    const db = fresh("a");
    putToolCall(db, call({ run: "run_a" }, { counts: {} }));
    expect(toolCallsForRun(db, "run_a").map((c) => c.tool)).toEqual(["x"]);
  });

  test("the run it STARTED, over the one it was pointed at: render(run_a) made run_b", () => {
    const db = fresh("b");
    putToolCall(db, call({ run: "run_a" }, { runId: "run_b" }));
    expect(toolCallsForRun(db, "run_b")).toHaveLength(1);
    expect(toolCallsForRun(db, "run_a")).toHaveLength(0);
  });

  test("a refused call still belongs to the run it was aimed at", () => {
    const db = fresh("c");
    putToolCall(db, call({ run: "run_a" }));
    expect(toolCallsForRun(db, "run_a")[0]?.ok).toBe(false);
  });

  test("a call about no run is recorded and belongs to none", () => {
    const db = fresh("d");
    putToolCall(db, call({ topic: "x" }, { ok: 1 }));
    expect(toolCallsForRun(db, "")).toHaveLength(0);
  });
});

describe("an edit node knows which turn staged it", () => {
  test("propose_edit writes the turn it ran in", async () => {
    const dbPath = join(dir, "e.db");
    createDb(dbPath);
    const res = await runTool(proposeEdit as never, {
      run: "run_e", instruction: "drop it", ops: [{ op: "cut", shot: "shot-0001" }],
      facts: [
        { id: "shot-0000", startMs: 0, durationMs: 6000, cues: ["a"] },
        { id: "shot-0001", startMs: 6000, durationMs: 5000, cues: ["b"] },
      ],
    } as never, { caller: "editor", busy: () => false, budget: budgetOf(1), dbPath, turnId: "turn_e" });
    expect(res.ok).toBe(true);
    expect(editNodesFor(createDb(dbPath), "run_e")[0]?.turnId).toBe("turn_e");
  });
});

describe("a re-render knows what it re-rendered", () => {
  test("the edit node travels on the argv", () => {
    const argv = argvForRedo({ fromRun: "run_a", runId: "run_b", editsPath: "/e", atNode: "node_1" });
    expect(argv.slice(-2)).toEqual(["--at-node", "node_1"]);
  });

  test("no node, no flag: a clean redo is not 'at' anything", () => {
    expect(argvForRedo({ fromRun: "a", runId: "b", editsPath: "/e" })).not.toContain("--at-node");
  });

  test("the run row records its parent run and node", async () => {
    const db = fresh("p");
    await runPipeline({
      db, profile: await loadProfile("profiles/mock.yaml"), format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_child", workDir: join(dir, "w"), artifactsDir: join(dir, "art"),
      seed: 0, topic: "t", targetMinutes: 1, fromRun: "run_parent", fromNode: "node_1",
    });
    const row = runById(db, "run_child");
    expect(row?.fromRun).toBe("run_parent");
    expect(row?.fromNode).toBe("node_1");
  });
});
