import type { JsonSchema } from "@core/json-schema.ts";
import type { Answer } from "@core/agent-run.ts";
import type { AnyTool } from "@core/tool.ts";

/**
 * The shape a local model is allowed to answer in.
 *
 * Flat and enum-constrained, because that is what makes a 7B's output checkable.
 * Round three scored 85% with a closed vocabulary and worked examples; round one
 * scored 30% with an open one, and the difference was the schema, not the model.
 * A field a model can fill with anything is a field it will.
 *
 * `args` is deliberately NOT a nested schema per tool. Ollama's `format` would
 * accept one, but a 7B filling a different object shape per tool is the open-ended
 * task that failed; the tools that are offered locally all take flat, few-field
 * inputs, and `runTool` validates what arrives anyway.
 */
export function decisionSchema(tools: ReadonlyArray<AnyTool>): JsonSchema {
  const local = tools.filter((t) => t.meta.local).map((t) => t.meta.name);
  return {
    type: "object",
    properties: {
      tool: {
        type: "string",
        enum: local,
        description: "The tool to use. Leave out only if you are asking a question.",
      },
      args: {
        type: "object",
        properties: {
          run: { type: "string", description: "A run id, when a tool takes one." },
          shot: { type: "string", description: "A shot id such as shot-0002." },
          seconds: { type: "number", description: "retime only: the shot's NEW length." },
          preset: {
            type: "string",
            enum: ["still", "zoomIn", "zoomOut", "panLeft", "panRight"],
            description: "motion only.",
          },
          gainDb: { type: "number", description: "level only: negative is quieter." },
          instruction: { type: "string", description: "The person's own words." },
        },
      },
      ask: {
        type: "string",
        description:
          "ONE question, naming the choices you are between. Use only when you " +
          "genuinely cannot tell which shots are meant. Leave out if you used a tool.",
      },
      done: {
        type: "boolean",
        description: "True only when you have already acted and there is nothing left.",
      },
    },
  };
}

/**
 * What came back, as the loop's `Answer`.
 *
 * A question wins over a tool in the same answer: a model that asks AND acts has not
 * decided, and the question is the safe half. An empty answer maps to `done` rather
 * than being accepted quietly — the LOOP decides whether done is legal, and it
 * refuses one that follows no action. That is round two's failure made unreachable.
 */
export function readAnswer(raw: unknown): Answer {
  const r = (raw ?? {}) as {
    tool?: unknown; args?: unknown; ask?: unknown; done?: unknown;
  };
  if (typeof r.ask === "string" && r.ask.trim() !== "") return { ask: r.ask.trim() };
  if (typeof r.tool === "string" && r.tool !== "") {
    return { tool: r.tool, args: r.args ?? {} };
  }
  return { done: true };
}
