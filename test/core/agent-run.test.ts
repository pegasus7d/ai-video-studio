import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { budgetOf, defineTool, erase, type ToolContext } from "@core/tool.ts";
import { direct, type Answer } from "@core/agent-run.ts";

/**
 * The local loop: a model that picks a tool, and code that holds the loop.
 *
 * The termination rules here are not taste. Round two of the ops eval produced
 * PARALYSIS — sixteen of twenty answers were an empty ops array with no question —
 * and an empty answer is indistinguishable from a working agent that decided
 * nothing was wrong. So "do nothing" is not expressible: a turn ends with an act, a
 * question, or an explicit refusal that says why.
 *
 * The model is injected. A loop that can only be tested against a running daemon is
 * a loop nobody tests.
 */
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  caller: "editor", busy: () => false, budget: budgetOf(2), ...over,
});

const reads: string[] = [];
const look = defineTool({
  meta: { name: "look", mutates: false, costs: "ms", local: true, summary: "Reads." },
  input: z.strictObject({}),
  output: z.strictObject({ seen: z.string() }),
  run: () => { reads.push("look"); return { seen: "three shots" }; },
});
const act = defineTool({
  meta: { name: "act", mutates: true, costs: "ms", local: true, summary: "Stages." },
  input: z.strictObject({ n: z.number() }),
  output: z.strictObject({ staged: z.number() }),
  run: ({ n }) => ({ staged: n }),
});
const spend = defineTool({
  meta: { name: "spend", mutates: true, costs: "minutes", local: true, summary: "Renders." },
  input: z.strictObject({}),
  output: z.strictObject({ runId: z.string() }),
  run: () => ({ runId: "run_x" }),
});

/** Erased once, where the cast is named, rather than at four call sites. */
const KIT = [erase(look), erase(act), erase(spend)];

/** A model that reads from a script, so a turn's shape is exactly specified. */
const scripted = (...answers: Answer[]) => {
  let i = 0;
  return () => Promise.resolve(answers[Math.min(i++, answers.length - 1)] as Answer);
};

const run = (model: ReturnType<typeof scripted>, over: Partial<ToolContext> = {}) =>
  direct({
    request: "make it punchier",
    system: "you are a director",
    tools: KIT,
    model,
    ctx: ctx(over),
    turnId: "t1",
  });

describe("a turn that works", () => {
  test("reads, then acts, then is done", async () => {
    reads.length = 0;
    const out = await run(scripted(
      { tool: "look", args: {} },
      { tool: "act", args: { n: 2 } },
      { done: true },
    ));
    expect(out.kind).toBe("acted");
    expect(reads).toEqual(["look"]);
    expect(out.calls.map((c) => c.tool)).toEqual(["look", "act"]);
  });

  test("a question ends the turn immediately, and stages nothing", async () => {
    const out = await run(scripted({ ask: "Which part drags?" }));
    expect(out.kind).toBe("ask");
    expect(out.question).toBe("Which part drags?");
    expect(out.calls).toEqual([]);
  });
});

describe("doing nothing is not an answer", () => {
  /**
   * The round-two failure, made inexpressible. An empty answer looks exactly like a
   * working agent that decided the film was fine, so it must never reach a person as
   * an empty staged card.
   */
  test("done before any act is refused and retried, with the reason quoted back", async () => {
    const seen: string[] = [];
    let i = 0;
    const script: Answer[] = [
      { done: true },                   // nothing done yet: must be rejected
      { tool: "act", args: { n: 1 } },  // the retry acts, which ends the turn
    ];
    const model = (prompt: string) => {
      seen.push(prompt);
      return Promise.resolve(script[Math.min(i++, script.length - 1)] as Answer);
    };
    const out = await direct({
      request: "x", system: "s", tools: KIT, model, ctx: ctx(), turnId: "t2",
    });
    expect(out.kind).toBe("acted");
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain("done");
  });

  test("two empty answers in a row is a refusal, never an empty staged card", async () => {
    const out = await run(scripted({ done: true }, { done: true }, { done: true }));
    expect(out.kind).toBe("refuse");
    expect(out.reason).toBeDefined();
  });
});

describe("the limits that stop a loop", () => {
  /**
   * Found by reading a real trace, not by thinking. "slow it down a bit" through the
   * chat staged FOUR separate edit chains for one instruction, because staging costs
   * milliseconds and nothing stopped the loop. A turn is one decision; a second
   * staging is the model arguing with itself at the person's expense.
   */
  test("a successful mutating call ends the turn — a director stages once", async () => {
    const out = await run(scripted(
      { tool: "act", args: { n: 1 } },
      { tool: "act", args: { n: 2 } },
      { tool: "act", args: { n: 3 } },
    ));
    expect(out.kind).toBe("acted");
    expect(out.calls.filter((c) => c.tool === "act" && c.ok)).toHaveLength(1);
  });

  test("a REFUSED mutating call does not end it, so a mistake can be corrected", async () => {
    const out = await run(scripted(
      { tool: "act", args: { n: "no" } },
      { tool: "act", args: { n: 2 } },
    ));
    expect(out.kind).toBe("acted");
    expect(out.calls).toHaveLength(2);
  });

  test("a tool that costs minutes ends the turn — a person sees it before more is spent", async () => {
    const out = await run(scripted(
      { tool: "spend", args: {} },
      { tool: "spend", args: {} },
    ));
    expect(out.calls.filter((c) => c.tool === "spend")).toHaveLength(1);
  });

  test("the call budget is never exceeded, however long the model would go on", async () => {
    const out = await direct({
      request: "x", system: "s", tools: KIT,
      model: scripted({ tool: "look", args: {} }),
      ctx: ctx(), turnId: "t3", maxCalls: 3,
    });
    expect(out.calls.length).toBeLessThanOrEqual(3);
    expect(out.kind).toBe("refuse");
  });

  test("a tool the model invented is a refusal it can read, not a crash", async () => {
    const out = await run(scripted(
      { tool: "teleport", args: {} },
      { tool: "act", args: { n: 1 } },
      { done: true },
    ));
    expect(out.kind).toBe("acted");
    expect(out.calls[0]?.ok).toBe(false);
  });

  test("a tool refusal is fed back, so the next answer can be different", async () => {
    const prompts: string[] = [];
    let i = 0;
    const model = (p: string) => {
      prompts.push(p);
      const script: Answer[] = [
        { tool: "act", args: { n: "two" } },  // refused: wrong type
        { tool: "act", args: { n: 2 } },      // succeeds, which ends the turn
      ];
      return Promise.resolve(script[Math.min(i++, script.length - 1)] as Answer);
    };
    const out = await direct({
      request: "x", system: "s", tools: KIT, model, ctx: ctx(), turnId: "t4",
    });
    expect(out.kind).toBe("acted");
    expect(prompts[1]).toContain("bad-input");
  });
});


describe("injected values", () => {
  test("a strict tool is given only the injected keys it takes", async () => {
    const seen: unknown[] = [];
    const strict = defineTool({
      meta: { name: "strict", mutates: false, costs: "ms", local: true, summary: "Reads a run." },
      input: z.strictObject({ run: z.string().optional() }),
      output: z.strictObject({ ok: z.boolean() }),
      run: (a) => { seen.push(a); return { ok: true }; },
    });
    const out = await direct({
      request: "check it", system: "s", tools: [erase(strict)], ctx: ctx(), turnId: "t1",
      model: scripted({ tool: "strict", args: {} }, { done: true }),
      inject: { run: "run_x", facts: [1], instruction: "x", film: {} },
    });
    expect(out.calls[0]?.ok).toBe(true);
    expect(seen).toEqual([{ run: "run_x" }]);
  });
});
