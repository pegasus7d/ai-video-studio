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
/**
 * Arguments the LOOP fills in, so the model never has to say them.
 *
 * Which run, and what the shots are, are facts the caller already holds. Making a 7B
 * echo a fourteen-shot array back is tokens spent on transcription, and a
 * transcription error becomes a refusal it cannot understand. `instruction` is the
 * person's own sentence, which the loop has verbatim and the model can only garble.
 */
export const INJECTED = ["run", "facts", "instruction", "head"] as const;

export function decisionSchema(
  tools: ReadonlyArray<AnyTool>,
  opts: { readonly look?: boolean; readonly why?: boolean } = {},
): JsonSchema {
  const local = tools.filter((t) => t.meta.local).map((t) => t.meta.name);
  return {
    type: "object",
    properties: {
      // First, so it is generated before the choice it explains (plan 07 S10). A 7B
      // has no hidden reasoning to show; one sentence is what it can honestly give.
      ...(opts.why === true ? {
        why: { type: "string", description: "One short sentence, under 200 characters: why this step." },
      } : {}),
      tool: {
        type: "string",
        enum: local,
        description: "The tool to use. Leave out only if you are asking a question.",
      },
      args: {
        type: "object",
        properties: {
          // The edit vocabulary, flat. This is the shape round three scored 85% on;
          // an earlier version of this file offered `shot` and `seconds` as loose
          // fields and no `ops` at all, so `propose_edit` could not be called and
          // the eval measured a schema while appearing to measure a model.
          ops: {
            type: "array",
            maxItems: 3,
            description: "One to three operations. Two shots that matter beats every shot.",
            items: {
              type: "object",
              properties: {
                op: { type: "string", enum: ["retime", "cut", "motion", "level"] },
                shot: { type: "string", description: "A shot id from the list, e.g. shot-0002." },
                seconds: {
                  type: "number",
                  description: "retime only: the shot's NEW length. Never below its min.",
                },
                preset: {
                  type: "string",
                  enum: ["still", "zoomIn", "zoomOut", "panLeft", "panRight"],
                  description: "motion only.",
                },
                gainDb: { type: "number", description: "level only: negative is quieter." },
              },
              required: ["op", "shot"],
            },
          },
          stage: { type: "string", description: "redo_stage only: which stage." },
          query: { type: "string", description: "find_block only: what the block is for, in a few words." },
          steps: {
            type: "array", maxItems: 5,
            items: { type: "string", enum: ["read", "check", "edit", "look", "render"] },
            description: "plan only: the steps you will take, in order.",
          },
        },
      },
      ask: {
        type: "string",
        description:
          "ONE question, naming the choices you are between. Use only when you " +
          "genuinely cannot tell which shots are meant. Leave out if you used a tool.",
      },
      // Only a turn with a goal has a measure to look at (loop v2, plan 07 §4.5).
      ...(opts.look === true ? {
        look: {
          type: "boolean",
          description: "True to measure the film after your change. Required after every change.",
        },
      } : {}),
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
    tool?: unknown; args?: unknown; ask?: unknown; look?: unknown; done?: unknown; why?: unknown;
  };
  if (typeof r.ask === "string" && r.ask.trim() !== "") return { ask: r.ask.trim() };
  if (typeof r.tool === "string" && r.tool !== "") {
    const why = typeof r.why === "string" && r.why.trim() !== "" ? { why: r.why.trim().slice(0, 200) } : {};
    return { tool: r.tool, args: r.args ?? {}, ...why };
  }
  if (r.look === true) return { look: true };
  return { done: true };
}
