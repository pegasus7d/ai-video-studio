import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { defineTool, erase } from "@core/tool.ts";
import { decisionSchema, readAnswer } from "@core/decision.ts";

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
