import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { budgetOf, defineTool, erase, type ToolContext } from "@core/tool.ts";
import { direct, type Answer } from "@core/agent-run.ts";

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  caller: "editor", busy: () => false, budget: budgetOf(2), ...over,
});
const act = defineTool({
  meta: { name: "act", mutates: true, costs: "ms", local: true, summary: "Stages." },
  input: z.strictObject({ n: z.number() }),
  output: z.strictObject({ staged: z.number() }),
  run: ({ n }) => ({ staged: n }),
});
const KIT = [erase(act)];
const scripted = (...answers: Answer[]) => {
  let i = 0;
  return () => Promise.resolve(answers[Math.min(i++, answers.length - 1)] as Answer);
};
const run = (model: ReturnType<typeof scripted>) =>
  direct({ request: "make it punchier", system: "s", tools: KIT, model, ctx: ctx(), turnId: "t1" });

/**
 * Loop v2 (plan 07 §4.5): a turn with a GOAL may take several steps, but only while a
 * measure computed by code keeps falling. The protection the one-mutation rule gave —
 * "slow it down a bit" staged four chains — is kept by naming its condition instead.
 */
describe("a turn with a goal", () => {
  /** A measure that reads how many `act` calls have succeeded, minus a floor. */
  const falling = (start: number, perAct: number) => ({
    measure: (calls: ReadonlyArray<{ tool: string; ok: boolean }>) => {
      const n = calls.filter((c) => c.tool === "act" && c.ok).length;
      const value = Math.max(0, start - perAct * n);
      return Promise.resolve({ value, seen: `${value} findings` });
    },
  });
  const withGoal = (model: ReturnType<typeof scripted>, goal = falling(3, 1)) => direct({
    request: "fix what the check finds", system: "s", tools: KIT, model,
    ctx: ctx(), turnId: "g1", goal,
  });

  test("a second mutation with no intervening look is refused", async () => {
    const out = await withGoal(scripted(
      { tool: "act", args: { n: 1 } },
      { tool: "act", args: { n: 2 } },
      { done: true },
    ));
    expect(out.kind).toBe("acted");
    const acts = out.calls.filter((c) => c.tool === "act");
    expect(acts.map((c) => c.ok)).toEqual([true, false]);
    expect(acts[1]?.code).toBe("look-first");
  });

  test("a look whose measure fell allows the next mutation", async () => {
    const out = await withGoal(scripted(
      { tool: "act", args: { n: 1 } },
      { look: true },
      { tool: "act", args: { n: 2 } },
      { look: true },
      { done: true },
    ), falling(5, 1));
    expect(out.calls.filter((c) => c.tool === "act" && c.ok)).toHaveLength(2);
    expect(out.measure).toEqual({ before: 5, after: 3 });
    expect(out.calls.filter((c) => c.tool === "look").map((c) => c.measure)).toEqual([4, 3]);
  });

  test("a second mutation after a look whose measure did not fall ends the turn", async () => {
    const out = await withGoal(scripted(
      { tool: "act", args: { n: 1 } },
      { look: true },
      { tool: "act", args: { n: 2 } },
    ), falling(3, 0));
    expect(out.kind).toBe("acted");
    expect(out.calls.filter((c) => c.tool === "act")).toHaveLength(1);
    expect(out.reason).toContain("did not fall");
  });

  test("the measure reaching zero ends the turn: the goal is met", async () => {
    const out = await withGoal(scripted(
      { tool: "act", args: { n: 1 } },
      { look: true },
      { tool: "act", args: { n: 2 } },
    ), falling(1, 1));
    expect(out.calls.filter((c) => c.tool === "act")).toHaveLength(1);
    expect(out.measure).toEqual({ before: 1, after: 0 });
  });

  /**
   * Measured, not imagined: with --with look, qwen staged, looked, then asked "Should we
   * also…?" — and the turn ended as a bare question, dropping the change it had staged
   * (edit 12/20 in its first run). A question after acting is a follow-up; the change stands.
   */
  test("a question after a change keeps the change and carries the question", async () => {
    const out = await withGoal(scripted(
      { tool: "act", args: { n: 1 } },
      { look: true },
      { ask: "Should we also slow shot-0004?" },
    ), falling(3, 1));
    expect(out.kind).toBe("acted");
    expect(out.question).toBe("Should we also slow shot-0004?");
    expect(out.calls.filter((c) => c.tool === "act" && c.ok)).toHaveLength(1);
  });

  /** The real trace, replayed: four stagings for "slow it down a bit". */
  test("the four-chains trace now stages one", async () => {
    const four = scripted(
      { tool: "act", args: { n: 1 } },
      { tool: "act", args: { n: 2 } },
      { tool: "act", args: { n: 3 } },
      { tool: "act", args: { n: 4 } },
    );
    const out = await withGoal(four);
    expect(out.calls.filter((c) => c.tool === "act" && c.ok)).toHaveLength(1);
  });

  /** P0 = `blocking`; the total may rise (an explicit "slow it down" adds P1s), a P0 may not. */
  const worse = (blocking: boolean) => ({
    measure: (calls: ReadonlyArray<{ tool: string; ok: boolean }>) => {
      const n = calls.filter((c) => c.tool === "act" && c.ok).length;
      return Promise.resolve({ value: 2 + n, blocking: blocking ? n : 0, seen: `${2 + n} findings` });
    },
  });

  test("final gate: a change never looked at is measured by code, and taken off if it added a P0", async () => {
    const out = await withGoal(scripted({ tool: "act", args: { n: 1 } }, { done: true }), worse(true));
    expect(out.kind).toBe("refuse");
    expect(out.measure).toEqual({ before: 2, after: 3 });
    expect(out.reason).toContain("P0");
    expect(out.calls.at(-1)).toMatchObject({ tool: "look", args: { by: "gate" } });
  });

  test("final gate: a change that only added lesser findings stands, and the reply says what was measured", async () => {
    const out = await withGoal(scripted({ tool: "act", args: { n: 1 } }, { done: true }), worse(false));
    expect(out.kind).toBe("acted");
    expect(out.measure).toEqual({ before: 2, after: 3 });
  });

  test("without a goal, look is not offered and the old one-mutation rule holds", async () => {
    const out = await run(scripted({ tool: "act", args: { n: 1 } }, { look: true }));
    expect(out.kind).toBe("acted");
    expect(out.measure).toBeUndefined();
  });
});

describe("repair before refuse", () => {
  test("an index where an id was wanted is repaired and the row says so", async () => {
    const out = await direct({
      request: "x", system: "s", tools: KIT, ctx: ctx(), turnId: "r1",
      model: scripted({ tool: "act", args: { n: "2" } }),
      repair: (_tool, args) => typeof args["n"] === "string"
        ? { args: { ...args, n: Number(args["n"]) }, repairs: [`n "${String(args["n"])}" read as ${Number(args["n"])}`] }
        : { args, repairs: [] },
    });
    expect(out.kind).toBe("acted");
    expect(out.calls[0]?.ok).toBe(true);
    expect(out.calls[0]?.repaired).toEqual(['n "2" read as 2']);
  });
});

describe("a question that already names its answer", () => {
  /**
   * S1's count: `asked-when-clear` was the 7B's largest loss (17 over five runs) —
   * "Should we extend shot-0013…?" when the person said "the last shot is too short".
   * A question that names the target is a decision wearing a question mark.
   */
  test("is sent back once with the reason, and the next answer stands", async () => {
    const prompts: string[] = [];
    let i = 0;
    const script: Answer[] = [{ ask: "Should we extend shot-0013?" }, { tool: "act", args: { n: 1 } }];
    const out = await direct({
      request: "x", system: "s", tools: KIT, ctx: ctx(), turnId: "q1",
      model: (p) => { prompts.push(p); return Promise.resolve(script[Math.min(i++, 1)] as Answer); },
      vetAsk: (q) => (q.includes("shot-") ? "Your question names the shot; act on it." : undefined),
    });
    expect(out.kind).toBe("acted");
    expect(prompts[1]).toContain("act on it");
  });

  test("a second question is accepted — the bounce happens once", async () => {
    const out = await direct({
      request: "x", system: "s", tools: KIT, ctx: ctx(), turnId: "q2",
      model: scripted({ ask: "Which, shot-0001 or shot-0002?" }),
      vetAsk: () => "act on it",
    });
    expect(out.kind).toBe("ask");
  });
});
