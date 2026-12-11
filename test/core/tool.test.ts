import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { budgetOf, defineTool, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";

/**
 * A tool is the one surface a director touches.
 *
 * Both callers reach the same code: a host agent reads `z.toJSONSchema(input)` and
 * sends JSON; the local loop picks a name from an enum. So the contract has to carry
 * its own validation — a caller that sends the wrong shape must get a refusal it can
 * read, not a thrown stack, because for the local caller a thrown error is a dead turn.
 */

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  caller: "test",
  busy: () => false,
  budget: budgetOf(2),
  ...over,
});

const echo = defineTool({
  meta: { name: "echo", mutates: false, costs: "ms", local: true,
    summary: "Repeats what it is given." },
  input: z.object({ text: z.string() }),
  output: z.object({ text: z.string() }),
  run: ({ text }) => ({ text }),
});

describe("a tool refuses rather than throws", () => {
  test("bad input comes back as a readable refusal naming the field", async () => {
    const res = await runTool(echo, { text: 42 }, ctx());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("bad-input");
    expect(res.detail).toContain("text");
  });

  test("a good call returns the value, not a wrapper the caller must unpack twice", async () => {
    const res = await runTool(echo, { text: "hello" }, ctx());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ text: "hello" });
  });

  test("a tool whose own output is wrong fails loudly, not silently", async () => {
    const liar = defineTool({
      meta: { name: "liar", mutates: false, costs: "ms", local: true,
        summary: "Returns the wrong shape." },
      input: z.object({}),
      output: z.object({ n: z.number() }),
      run: () => ({ n: "not a number" }) as unknown as { n: number },
    });
    const res = await runTool(liar, {}, ctx());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("bad-output");
  });
});

describe("the gates every mutating tool passes before it runs", () => {
  /**
   * Nothing asks a person's permission: a prompt on every step is friction, and the
   * acts here are reversible — edit rows are append-only and undo moves the head.
   *
   * What is NOT reversible is time. A render is twenty to forty minutes of GPU on a
   * fanless machine that can only do one at a time, so the guard against a runaway
   * loop is a budget that runs out, not a question that interrupts.
   */
  const spent: string[] = [];
  const costly = defineTool({
    meta: { name: "costly", mutates: true, costs: "minutes", local: true,
      summary: "Spends real minutes." },
    input: z.strictObject({ run: z.string().default("x") }),
    output: z.object({ done: z.boolean() }),
    run: () => { spent.push("ran"); return { done: true }; },
  });

  test("it just runs — no one is asked", async () => {
    spent.length = 0;
    const res = await runTool(costly, {}, ctx());
    expect(res.ok).toBe(true);
    expect(spent).toEqual(["ran"]);
  });

  test("the budget runs out, and the third call is refused rather than spent", async () => {
    spent.length = 0;
    const shared = ctx({ budget: budgetOf(2) });
    await runTool(costly, {}, shared);
    await runTool(costly, {}, shared);
    const third = await runTool(costly, {}, shared);
    expect(third.ok).toBe(false);
    if (third.ok) return;
    expect(third.code).toBe("budget-spent");
    expect(spent).toEqual(["ran", "ran"]);
  });

  test("a refused call costs nothing, so a loop cannot starve itself on mistakes", async () => {
    const shared = ctx({ budget: budgetOf(1) });
    const bad = await runTool(costly, { nonsense: true }, shared);
    expect(bad.ok).toBe(false);
    expect(shared.budget.left()).toBe(1);
    const after = await runTool(costly, {}, shared);
    expect(after.ok).toBe(true);
  });

  /**
   * A misspelled argument must be an error, never a silent default.
   *
   * `z.object` STRIPS unknown keys. A model that sends `{shots: 2}` for `{shot: 2}`
   * would have the key dropped, the tool run on defaults, and a plausible wrong
   * result come back with no sign anything was ignored — the same silent-wrong shape
   * as the truncated prompt. Every tool input is therefore strict, and
   * `test/core/tools-sync.test.ts` holds the whole registry to it.
   */
  test("a misspelled argument is refused and names itself", async () => {
    const res = await runTool(costly, { runn: "x" }, ctx());
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("bad-input");
    expect(res.detail).toContain("runn");
  });

  test("a tool that costs milliseconds never touches the budget", async () => {
    const shared = ctx({ budget: budgetOf(0) });
    const res = await runTool(echo, { text: "x" }, shared);
    expect(res.ok).toBe(true);
  });

  test("while a render is going it refuses, and spends nothing", async () => {
    spent.length = 0;
    const shared = ctx({ busy: () => true, budget: budgetOf(2) });
    const res = await runTool(costly, {}, shared);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("busy");
    expect(spent).toEqual([]);
    expect(shared.budget.left()).toBe(2);
  });

  test("a read-only tool is never blocked by either gate", async () => {
    const res = await runTool(echo, { text: "x" }, ctx({ busy: () => true }));
    expect(res.ok).toBe(true);
  });
});

describe("what a host agent is handed", () => {
  test("the input schema serialises to JSON Schema a host can read", () => {
    const schema = z.toJSONSchema(echo.input) as { properties?: Record<string, unknown> };
    expect(schema.properties?.["text"]).toBeDefined();
  });
});
