import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { defineTool, runTool, type ToolContext } from "@core/tool.ts";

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
  approved: false,
  busy: () => false,
  ...over,
});

const echo = defineTool({
  meta: { name: "echo", mutates: false, costs: "ms", approval: false, local: true,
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
      meta: { name: "liar", mutates: false, costs: "ms", approval: false, local: true,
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
  const spent: string[] = [];
  const costly = defineTool({
    meta: { name: "costly", mutates: true, costs: "minutes", approval: true, local: true,
      summary: "Spends real minutes." },
    input: z.object({}),
    output: z.object({ done: z.boolean() }),
    run: () => { spent.push("ran"); return { done: true }; },
  });

  test("without a person's yes it refuses, and does not run", async () => {
    spent.length = 0;
    const res = await runTool(costly, {}, ctx({ approved: false }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("needs-approval");
    expect(spent).toEqual([]);
  });

  test("while a render is going it refuses, approved or not", async () => {
    spent.length = 0;
    const res = await runTool(costly, {}, ctx({ approved: true, busy: () => true }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("busy");
    expect(spent).toEqual([]);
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
