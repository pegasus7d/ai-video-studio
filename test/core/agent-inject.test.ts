import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { budgetOf, defineTool, erase } from "@core/tool.ts";
import { direct, type Answer } from "@core/agent-run.ts";

describe("injected values", () => {
  test("a strict tool is given only the injected keys it takes", async () => {
    const seen: unknown[] = [];
    const strict = defineTool({
      meta: { name: "strict", mutates: false, costs: "ms", local: true, summary: "Reads a run." },
      input: z.strictObject({ run: z.string().optional() }),
      output: z.strictObject({ ok: z.boolean() }),
      run: (a) => { seen.push(a); return { ok: true }; },
    });
    const answers: Answer[] = [{ tool: "strict", args: {} }];
    const out = await direct({
      request: "check it", system: "s", tools: [erase(strict)], ctx: { caller: "editor", busy: () => false, budget: budgetOf(2) }, turnId: "t1",
      model: () => Promise.resolve(answers.shift() ?? { done: true }),
      inject: { run: "run_x", facts: [1], instruction: "x", film: {} },
    });
    expect(out.calls[0]?.ok).toBe(true);
    expect(seen).toEqual([{ run: "run_x" }]);
  });
});
