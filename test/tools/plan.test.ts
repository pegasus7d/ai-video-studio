import { describe, expect, test } from "bun:test";
import { budgetOf, erase } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import plan, { STEPS } from "@tools/plan.ts";

/**
 * Planning is a tool call (plan 07 §4.5), so a plan is a `tool_calls` row and a
 * stream event with no new table. Read-only and closed: steps are names from a list,
 * at most five, because a 7B's free-text plan is a paragraph nothing can check.
 */
const ctx = { caller: "t", busy: () => false, budget: budgetOf(0) };

describe("plan", () => {
  test("returns the steps it was given, and changes nothing", async () => {
    expect(plan.meta.mutates).toBe(false);
    const res = await runTool(erase(plan), { steps: ["check", "edit", "look"] }, ctx);
    expect(res).toEqual({ ok: true, value: { steps: ["check", "edit", "look"] } });
  });

  test("a sixth step, or one not on the list, is refused", async () => {
    const six = await runTool(erase(plan), { steps: Array(6).fill("look") }, ctx);
    expect(six.ok).toBe(false);
    const odd = await runTool(erase(plan), { steps: ["meditate"] }, ctx);
    expect(odd.ok).toBe(false);
    expect(STEPS).toContain("look");
  });
});
