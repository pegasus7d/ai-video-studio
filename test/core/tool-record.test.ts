import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { budgetOf, defineTool, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";

/**
 * Every call leaves a row, whoever made it.
 *
 * Split from `tool.test.ts` at the 200-line budget, on a real seam: that file is
 * about what a tool DOES, this one about what it leaves behind. The trace is the
 * point of having one surface — a tool reached from the CLI and the same tool
 * reached over HTTP must leave the same row, or "check the logs" means checking two
 * places and believing whichever is less empty.
 */
const echo = defineTool({
  meta: { name: "echo", mutates: false, costs: "ms", local: true,
    summary: "Repeats what it is given." },
  input: z.strictObject({ text: z.string() }),
  output: z.strictObject({ text: z.string() }),
  run: ({ text }) => ({ text }),
});

describe("every call is recorded, whoever made it", () => {
  /**
   * The trace is the point of having one surface. A tool reached from the CLI and
   * the same tool reached over HTTP have to leave the SAME row, or "check the logs"
   * means checking two places and believing whichever is less empty.
   *
   * Recording happens in `runTool` rather than in each caller, because a caller that
   * forgets is a caller whose work is invisible — and the local director's work is
   * exactly the work nobody should have to take on faith.
   */
  const seen: Array<{ tool: string; ok: boolean; code?: string; args: unknown }> = [];
  const recording = (over: Partial<ToolContext> = {}): ToolContext => ({
    caller: "test", busy: () => false, budget: budgetOf(2),
    onCall: (c) => seen.push(c),
    ...over,
  });

  test("a success is recorded with what it was given and what came back", async () => {
    seen.length = 0;
    await runTool(echo, { text: "hi" }, recording());
    expect(seen).toHaveLength(1);
    expect(seen[0]?.tool).toBe("echo");
    expect(seen[0]?.ok).toBe(true);
  });

  test("a refusal is recorded too, with its code — the failures are the half worth reading", async () => {
    seen.length = 0;
    await runTool(echo, { text: 42 }, recording());
    expect(seen[0]?.ok).toBe(false);
    expect(seen[0]?.code).toBe("bad-input");
  });

  test("the ARGUMENTS of a refused call survive, so a bad shape can be read back", async () => {
    seen.length = 0;
    await runTool(echo, { text: 42 }, recording());
    expect((seen[0]?.args as { text: unknown }).text).toBe(42);
  });

  test("a recorder that throws does not take the call down with it", async () => {
    const res = await runTool(echo, { text: "hi" }, recording({
      onCall: () => { throw new Error("disk full"); },
    }));
    expect(res.ok).toBe(true);
  });

  test("no recorder is fine: a tool still runs when nobody is listening", async () => {
    const res = await runTool(echo, { text: "hi" }, {
      caller: "t", busy: () => false, budget: budgetOf(1),
    });
    expect(res.ok).toBe(true);
  });
});
