import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putToolCall, toolCallsFor } from "@core/tool-log.ts";

/**
 * Every tool call a director makes is a row.
 *
 * ADR 0010: unrecorded means it did not happen. Without this, "why did it cut shot 3"
 * has no answer — the edit node says WHAT was staged and by whom, and nothing says
 * what the director looked at first. A turn that read the check, read the timeline
 * and then staged one op is a legible decision; the same op with no trace is a guess
 * you have to take on faith.
 */
const db = () => createDb(join(mkdtempSync(join(tmpdir(), "toolcalls-")), "m.db"));

describe("what a turn leaves behind", () => {
  test("a call is recorded with what it was given and what came back", () => {
    const d = db();
    putToolCall(d, {
      turnId: "turn_1", seq: 0, tool: "check_film", caller: "editor",
      args: { run: "run_a" }, ok: true, result: { counts: { P1: 2 } }, durationMs: 12,
    });
    const rows = toolCallsFor(d, "turn_1");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tool).toBe("check_film");
    expect(rows[0]?.ok).toBe(true);
  });

  test("a refusal is recorded too — the failures are the interesting half", () => {
    const d = db();
    putToolCall(d, {
      turnId: "turn_2", seq: 0, tool: "propose_edit", caller: "editor",
      args: { ops: [] }, ok: false, code: "bad-input",
      detail: "ops: too small", durationMs: 3,
    });
    const [row] = toolCallsFor(d, "turn_2");
    expect(row?.ok).toBe(false);
    expect(row?.code).toBe("bad-input");
    expect(row?.detail).toContain("too small");
  });

  test("calls come back in the order they were made, not in insertion order by id", () => {
    const d = db();
    for (const [seq, tool] of ["read_timeline", "check_film", "propose_edit"].entries()) {
      putToolCall(d, { turnId: "t", seq, tool, caller: "editor", args: {}, ok: true,
        result: {}, durationMs: 1 });
    }
    expect(toolCallsFor(d, "t").map((r) => r.tool))
      .toEqual(["read_timeline", "check_film", "propose_edit"]);
  });

  test("another turn's calls are not mixed in", () => {
    const d = db();
    putToolCall(d, { turnId: "a", seq: 0, tool: "check_film", caller: "x", args: {},
      ok: true, result: {}, durationMs: 1 });
    putToolCall(d, { turnId: "b", seq: 0, tool: "render", caller: "x", args: {},
      ok: true, result: {}, durationMs: 1 });
    expect(toolCallsFor(d, "a")).toHaveLength(1);
  });

  test("args and result survive the round trip as values, not as [object Object]", () => {
    const d = db();
    putToolCall(d, {
      turnId: "t", seq: 0, tool: "propose_edit", caller: "editor",
      args: { ops: [{ op: "cut", shot: "shot-0002" }] },
      ok: true, result: { nodes: [{ id: "n1" }] }, durationMs: 4,
    });
    const [row] = toolCallsFor(d, "t");
    expect((row?.args as { ops: Array<{ shot: string }> }).ops[0]?.shot).toBe("shot-0002");
  });
});

describe("loop v2 leaves its reasons on the row (plan 07 §5, S9)", () => {
  test("a repaired call says what was repaired; a look carries its measure", () => {
    const d = db();
    putToolCall(d, {
      turnId: "turn_v2", seq: 0, tool: "propose_edit", caller: "editor", args: {}, ok: true,
      durationMs: 1, repaired: ["shot 2 read as shot-0002"],
    });
    putToolCall(d, { turnId: "turn_v2", seq: 1, tool: "look", caller: "editor", args: {}, ok: true, durationMs: 1, measure: 3 });
    const [staged, look] = toolCallsFor(d, "turn_v2");
    expect(staged?.repaired).toEqual(["shot 2 read as shot-0002"]);
    expect(look?.measure).toBe(3);
    expect(look?.repaired).toBeUndefined();
  });
});
