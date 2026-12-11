import { describe, expect, test } from "bun:test";
import { budgetOf, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import render from "@tools/render.ts";
import generate from "@tools/generate.ts";

/**
 * The three gates in front of anything that spends real minutes.
 *
 * A render is twenty to forty minutes of GPU on a fanless machine that can do one at
 * a time. Nobody is asked for permission — the acts are reversible and a prompt per
 * step is friction — so what stops a loop from starting four of them is: one at a
 * time, a budget that runs out, and the fact that a refused call spends nothing.
 *
 * The spawn itself is a capability on the context, as `busy()` already is. A tool may
 * not import `api/` (it is the surface `api/` calls), and a context with no `spawn`
 * is a read-only caller that cannot start work by construction rather than by rule.
 */
const started: Array<Record<string, unknown>> = [];

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  caller: "test",
  busy: () => false,
  budget: budgetOf(2),
  spawn: async (req) => {
    started.push(req as unknown as Record<string, unknown>);
    return "run_fake";
  },
  ...over,
});

describe("generate", () => {
  test("starts a run and hands back its id", async () => {
    started.length = 0;
    const res = await runTool(generate as never, { topic: "lighthouses" } as never, ctx());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect((res.value as { runId: string }).runId).toBe("run_fake");
    expect(started).toHaveLength(1);
  });

  test("the brief reaches the run: length, images and whether it moves", async () => {
    started.length = 0;
    await runTool(generate as never, {
      topic: "the deep sea", minutes: 0.5, images: 3, animated: true,
    } as never, ctx());
    expect(started[0]).toMatchObject({ topic: "the deep sea", minutes: 0.5, images: 3 });
    expect(String(started[0]?.["profileId"])).toContain("animated");
  });

  test("while a render is going it refuses, and starts nothing", async () => {
    started.length = 0;
    const res = await runTool(generate as never, { topic: "x" } as never,
      ctx({ busy: () => true }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("busy");
    expect(started).toEqual([]);
  });

  test("with no minutes left it refuses, and starts nothing", async () => {
    started.length = 0;
    const res = await runTool(generate as never, { topic: "x" } as never,
      ctx({ budget: budgetOf(0) }));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("budget-spent");
    expect(started).toEqual([]);
  });

  test("a caller with no spawn cannot start work, and says so rather than crashing", async () => {
    const readOnly = { caller: "t", busy: () => false, budget: budgetOf(2) } as ToolContext;
    const res = await runTool(generate as never, { topic: "x" } as never, readOnly);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("failed");
    expect(res.detail.toLowerCase()).toContain("cannot start");
  });

  test("two runs in a row spend two of the budget, and the third is refused", async () => {
    started.length = 0;
    const shared = ctx({ budget: budgetOf(2) });
    await runTool(generate as never, { topic: "a" } as never, shared);
    await runTool(generate as never, { topic: "b" } as never, shared);
    const third = await runTool(generate as never, { topic: "c" } as never, shared);
    expect(third.ok).toBe(false);
    expect(started).toHaveLength(2);
  });
});

describe("render", () => {
  test("re-renders an existing run at a given head", async () => {
    started.length = 0;
    const res = await runTool(render as never,
      { run: "run_old", head: "node_abc" } as never, ctx());
    expect(res.ok).toBe(true);
    expect(started[0]).toMatchObject({ fromRun: "run_old", atNode: "node_abc" });
  });

  test("no head means the current head, not a silent re-render of the original", async () => {
    started.length = 0;
    await runTool(render as never, { run: "run_old" } as never, ctx());
    expect(started[0]?.["atNode"]).toBeUndefined();
  });

  test("it is the same budget: a director cannot stage, render, stage, render freely", async () => {
    const shared = ctx({ budget: budgetOf(1) });
    await runTool(render as never, { run: "a" } as never, shared);
    const second = await runTool(render as never, { run: "b" } as never, shared);
    expect(second.ok).toBe(false);
  });
});
