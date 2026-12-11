import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putToolCall } from "@core/tool-log.ts";
import { traceTools } from "@cli/trace-tools.ts";

/**
 * Reading back what a director did.
 *
 * A trace nobody can read is a table, not a trace. This is the whole payoff of
 * recording every call: "why did it cut shot 3" becomes a list you can look at —
 * what it read first, what it was refused, and how long each took.
 */
const db = createDb(join(mkdtempSync(join(tmpdir(), "trace-tools-")), "m.db"));

for (const [seq, c] of [
  { tool: "check_film", ok: true, result: { counts: { P1: 2 } }, durationMs: 12 },
  { tool: "read_timeline", ok: true, result: { runId: "run_a" }, durationMs: 8 },
  { tool: "propose_edit", ok: false, code: "bad-input", detail: "ops: too small", durationMs: 3 },
  { tool: "propose_edit", ok: true, result: { nodes: [{ id: "n1" }] }, durationMs: 5 },
].entries()) {
  putToolCall(db, { turnId: "turn_1", seq, caller: "editor", args: { run: "run_a" }, ...c });
}
putToolCall(db, {
  turnId: "turn_2", seq: 0, tool: "render", caller: "chat",
  args: {}, ok: true, result: {}, durationMs: 400,
});

describe("one turn", () => {
  const { text, found } = traceTools(db, { turnId: "turn_1" });

  test("every call is there, in order", () => {
    expect(found).toBe(true);
    const order = ["check_film", "read_timeline", "propose_edit"].map((t) => text.indexOf(t));
    expect(order[0]).toBeLessThan(order[1] as number);
    expect(order[1]).toBeLessThan(order[2] as number);
  });

  test("a refusal shows its code AND why — the half worth reading", () => {
    expect(text).toContain("bad-input");
    expect(text).toContain("too small");
  });

  test("each call carries how long it took", () => {
    expect(text).toMatch(/12\s*ms/u);
  });

  test("another turn's calls are not mixed in", () => {
    expect(text).not.toContain("render");
  });
});

describe("when there is nothing", () => {
  test("a turn nobody made says so, and reports not found", () => {
    const { text, found } = traceTools(db, { turnId: "turn_nope" });
    expect(found).toBe(false);
    expect(text.toLowerCase()).toContain("no tool calls");
  });
});

describe("--json", () => {
  test("gives the rows as values, for anything that is not a person", () => {
    const { text } = traceTools(db, { turnId: "turn_1", json: true });
    const rows = JSON.parse(text) as Array<{ tool: string; ok: boolean }>;
    expect(rows).toHaveLength(4);
    expect(rows[2]?.ok).toBe(false);
  });
});
