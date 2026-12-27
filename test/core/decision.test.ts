import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { defineTool, erase } from "@core/tool.ts";
import { answerGrammar } from "@core/answer-grammar.ts";
import { decisionSchema, readAnswer } from "@core/decision.ts";
import proposeEdit from "@tools/propose_edit.ts";

/**
 * The shape a local model is allowed to answer in.
 *
 * Flat and enum-constrained, because that is what makes a 7B's output checkable:
 * round three scored 85% with a closed vocabulary and worked examples, round one 30%
 * with an open one. A field a model can fill with anything is a field it will.
 *
 * There is deliberately NO empty branch. Round two's failure was sixteen of twenty
 * answers coming back empty with no question — the schema has to make that
 * impossible rather than discourage it.
 */
const tools = [
  erase(defineTool({
    meta: { name: "check_film", mutates: false, costs: "ms", local: true, summary: "x" },
    input: z.strictObject({ run: z.string().optional() }),
    output: z.strictObject({}), run: () => ({}),
  })),
  erase(defineTool({
    meta: { name: "redo_stage", mutates: true, costs: "minutes", local: false, summary: "y" },
    input: z.strictObject({ run: z.string(), stage: z.string() }),
    output: z.strictObject({}), run: () => ({}),
  })),
];

describe("what the schema offers", () => {
  const schema = decisionSchema(tools) as unknown as {
    properties: { tool: { enum: string[] }; ask: unknown; done: unknown };
  };

  test("the tool name is a closed list, so a name cannot be invented", () => {
    expect(schema.properties.tool.enum).toContain("check_film");
  });

  test("a tool not offered to the local caller is not in the list", () => {
    expect(schema.properties.tool.enum).not.toContain("redo_stage");
  });

  test("asking and finishing are both expressible, so neither needs inventing", () => {
    expect(schema.properties.ask).toBeDefined();
    expect(schema.properties.done).toBeDefined();
  });
});

describe("reading what came back", () => {
  test("a tool call becomes one", () => {
    expect(readAnswer({ tool: "check_film", args: { run: "a" } }))
      .toEqual({ tool: "check_film", args: { run: "a" } });
  });

  test("a question wins over anything else in the same answer", () => {
    // A model that asks AND acts has not decided. The question is the safe half.
    expect(readAnswer({ ask: "which part?", tool: "check_film" }))
      .toEqual({ ask: "which part?" });
  });

  test("an empty answer is read as done, which the loop then refuses", () => {
    // Not silently accepted: the LOOP decides whether done is legal. Mapping it here
    // keeps the schema honest — the model said nothing, and nothing means nothing.
    expect(readAnswer({})).toEqual({ done: true });
  });

  test("a blank question is not a question", () => {
    expect(readAnswer({ ask: "   " })).toEqual({ done: true });
  });

  test("missing args default to empty rather than undefined", () => {
    expect(readAnswer({ tool: "check_film" })).toEqual({ tool: "check_film", args: {} });
  });
});

describe("look (loop v2)", () => {
  const props = (s: ReturnType<typeof decisionSchema>) =>
    (s as { properties: Record<string, unknown> }).properties;

  test("offered only to a turn with a goal: there is nothing to look at otherwise", () => {
    expect(props(decisionSchema(tools))["look"]).toBeUndefined();
    expect(props(decisionSchema(tools, { look: true }))["look"]).toBeDefined();
  });

  test("look true is read as look; a tool in the same answer wins, a question wins over both", () => {
    expect(readAnswer({ look: true })).toEqual({ look: true });
    expect(readAnswer({ look: true, tool: "check_film", args: {} })).toEqual({ tool: "check_film", args: {} });
    expect(readAnswer({ look: true, ask: "Which?" })).toEqual({ ask: "Which?" });
  });
});

describe("the grammar a model answers under", () => {
  /**
   * Measured 2026-12-27: with every field optional, the 35B brain answered
   * `{"tool":"propose_edit"}` and stopped, which the grammar allowed. 0 of 7 edits.
   */
  type Branch = { properties: Record<string, never>; required: string[] };
  const kit = [erase(proposeEdit), ...tools];
  const branches = (opts: Parameters<typeof decisionSchema>[1] = {}): Branch[] =>
    (answerGrammar(decisionSchema(kit, opts), kit) as unknown as { anyOf: Branch[] }).anyOf;
  const ops = (b: Branch) => (b.properties["args"] as unknown as {
    required: string[]; properties: { ops: { minItems: number; items: { anyOf: Branch[] } } };
  });
  /** An op is named by its key, so the choice is written first whatever order the fields come in. */
  const opNamed = (b: Branch, name: string) => ops(b).properties.ops.items.anyOf
    .find((o) => o.required[0] === name)?.properties[name] as unknown as Branch | undefined;

  test("an edit cannot be named without its operations", () => {
    const edit = branches()[0]!;
    expect(edit.required).toEqual(["tool", "args"]);
    expect(ops(edit).required).toEqual(["ops"]);
    expect(ops(edit).properties.ops.minItems).toBe(1);
  });

  test("each operation carries its own fields, and no other operation's", () => {
    const retime = opNamed(branches()[0]!, "retime")!;
    expect(retime.required).toEqual(["shot", "seconds"]);
    expect(Object.keys(retime.properties)).toEqual(["shot", "seconds"]);
    const trim = opNamed(branches({ vocabulary: "clips" })[0]!, "trim")!;
    expect([...trim.required].sort()).toEqual(["clip", "edge", "toMs"]);
  });

  test('a change of sound always says its level: left optional, "make it quieter" came back without one', () => {
    expect(opNamed(branches({ vocabulary: "clips" })[0]!, "audio")!.required).toContain("gainDb");
  });

  test("an op named by its key is read as the op the tool takes, and one already in that shape is kept", () => {
    expect(readAnswer({ tool: "propose_edit", args: { ops: [{ split: { clip: "clip-0001", atMs: 4000 } }, { op: "delete", clip: "clip-0000" }] } }))
      .toEqual({ tool: "propose_edit", args: { ops: [{ op: "split", clip: "clip-0001", atMs: 4000 }, { op: "delete", clip: "clip-0000" }] } });
  });

  test("a field with a default may be left out", () => {
    const t = opNamed(branches({ vocabulary: "clips" })[0]!, "transition")!;
    expect(t.required).not.toContain("ms");
    expect(Object.keys(t.properties)).toContain("ms");
  });

  test("a question or done is one answer by itself, and an empty object is none", () => {
    expect(branches().map((b) => b.required)).toEqual([["tool", "args"], ["tool"], ["ask"], ["done"]]);
    expect(branches({ look: true }).map((b) => b.required)).toContainEqual(["look"]);
  });

  test("`why` still comes first, and an ablation without a question offers none", () => {
    expect(Object.keys(branches({ why: true })[0]!.properties)[0]).toBe("why");
    const s = decisionSchema(kit) as unknown as { properties: Record<string, unknown> };
    const { tool, args } = s.properties;
    const g = answerGrammar({ ...s, properties: { tool, args } } as never, kit) as unknown as { anyOf: Branch[] };
    expect(g.anyOf.every((b) => b.required[0] === "tool")).toBe(true);
  });
});
