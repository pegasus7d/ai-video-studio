import { describe, expect, test } from "bun:test";
import { budgetOf, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import redoStage from "@tools/redo_stage.ts";

/**
 * Re-run ONE stage against frozen input.
 *
 * The cheapest real act a director has. Everything upstream is a cache hit, so
 * redoing `image` for a film whose picture is wrong costs one image rather than a
 * whole run — the difference between a minute and forty. It is also the only honest
 * answer to "FLUX drew the wrong thing", which no edit op can express.
 */
const started: Array<Record<string, unknown>> = [];
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  caller: "test",
  busy: () => false,
  budget: budgetOf(2),
  spawn: async (req) => {
    started.push(req as unknown as Record<string, unknown>);
    return "run_redo";
  },
  ...over,
});

const call = (args: unknown, over: Partial<ToolContext> = {}) =>
  runTool(redoStage as never, args as never, ctx(over));

describe("which stage, and what it is allowed to be", () => {
  test("redoes a named stage of an existing run", async () => {
    started.length = 0;
    const res = await call({ run: "run_a", stage: "image" });
    expect(res.ok).toBe(true);
    expect(started[0]).toMatchObject({ kind: "redo", fromRun: "run_a", stage: "image" });
  });

  test("a stage that does not exist is refused by the schema, before anything spawns", async () => {
    started.length = 0;
    const res = await call({ run: "run_a", stage: "colour-grade" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("bad-input");
    expect(started).toEqual([]);
  });

  /**
   * The stage names come from the registry, not from a list written here. A list
   * would be a second place to add a stage and the first one anybody forgets —
   * `tools-sync` holds the same property for tools, and for the same reason.
   */
  test("the choices are the real stages, so a new stage is redoable the day it exists", async () => {
    const res = await call({ run: "run_a", stage: "compose" });
    expect(res.ok).toBe(true);
  });
});

describe("overrides, which are how a wrong picture is fixed", () => {
  test("a --set override travels with the request", async () => {
    started.length = 0;
    await call({ run: "run_a", stage: "image", set: ["providers.mlx/flux.steps=8"] });
    expect(started[0]?.["set"]).toEqual(["providers.mlx/flux.steps=8"]);
  });

  test("it is not offered to the local caller: free-form text is not a flat argument", () => {
    expect(redoStage.meta.local).toBe(false);
  });
});

describe("the gates", () => {
  test("it costs minutes, so it draws on the budget", async () => {
    const res = await call({ run: "run_a", stage: "image" }, { budget: budgetOf(0) });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("budget-spent");
  });

  test("while a render is going it refuses, and spawns nothing", async () => {
    started.length = 0;
    const res = await call({ run: "run_a", stage: "image" }, { busy: () => true });
    expect(res.ok).toBe(false);
    expect(started).toEqual([]);
  });
});
