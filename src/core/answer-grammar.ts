import { z } from "zod";
import { INJECTED } from "@core/decision.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import type { AnyTool } from "@core/tool.ts";

type Obj = Extract<JsonSchema, { type: "object" }>;
/** The part of a tool's input, as zod writes it out, that says which fields it must have. */
interface Input {
  readonly required?: ReadonlyArray<string>;
  readonly properties?: Readonly<Record<string, Input & { readonly const?: unknown }>>;
  readonly items?: { readonly oneOf?: ReadonlyArray<Input>; readonly anyOf?: ReadonlyArray<Input> };
}

/** `flat` cut down to what `input` takes, or undefined when it needs a field the vocabulary lacks. */
function cutTo(flat: Obj, input: Input, given: ReadonlyArray<string> = []): Obj | undefined {
  const required = (input.required ?? []).filter((f) => !given.includes(f));
  if (required.some((f) => !(f in flat.properties))) return undefined;
  const properties = Object.fromEntries(Object.entries(flat.properties).filter(([f]) => f in (input.properties ?? {})));
  return { ...flat, properties, required };
}

/**
 * The flat vocabulary as the grammar a model answers under: one branch per legal answer.
 *
 * Flat, every field is optional, and a grammar lets a model stop wherever it may. The 7B
 * filled `args` anyway; Qwen3.5-35B wrote `{"tool":"propose_edit"}` and stopped, on every
 * edit. So a tool comes with the arguments it requires and an op with its own fields,
 * both read from the tool's input, so a new op cannot be forgotten here.
 */
export function answerGrammar(schema: JsonSchema, tools: ReadonlyArray<AnyTool>): JsonSchema {
  if (schema.type !== "object") return schema;
  const { why, tool, args, ...alone } = schema.properties;
  const lead: Obj["properties"] = why === undefined ? {} : { why };
  const offered = tool?.type === "string" ? tool.enum ?? [] : [];

  const calls = tools.filter((t) => offered.includes(t.meta.name)).flatMap((t): Obj[] => {
    const input = z.toJSONSchema(t.input, { io: "input", unrepresentable: "any" }) as Input;
    const fit = args?.type === "object" ? cutTo(args, input, INJECTED) : undefined;
    if (fit === undefined) return [];
    const ops = fit.properties["ops"];
    const variants = input.properties?.["ops"]?.items;
    const full = ops?.type !== "array" ? fit : {
      ...fit, properties: { ...fit.properties, ops: { ...ops, minItems: 1, items: opGrammar(ops.items, variants?.oneOf ?? variants?.anyOf ?? []) } },
    };
    const needs = (full.required ?? []).length > 0;
    return [{
      type: "object", required: needs ? ["tool", "args"] : ["tool"],
      properties: { ...lead, tool: { type: "string", enum: [t.meta.name] }, ...(Object.keys(full.properties).length === 0 ? {} : { args: full }) },
    }];
  });
  const rest = Object.entries(alone).map(([name, s]): Obj =>
    ({ type: "object", properties: { ...lead, [name]: s }, required: [name] }));
  return { anyOf: [...calls, ...rest] };
}

/** Optional to the tool, but a model that may leave it out does: "make it quieter" came back with no level. */
const ALWAYS_SAID: Readonly<Record<string, ReadonlyArray<string>>> = { audio: ["gainDb"] };

/**
 * One shape per op on offer, `{"split": {"clip": …, "atMs": …}}`; `readAnswer` turns it back.
 * An op that needs a field the vocabulary does not carry is left out.
 *
 * The op is the KEY because Ollama has a model write an object's fields in alphabetical order,
 * not ours: with `op` a field, `clip` came first and the choice of op after it.
 */
function opGrammar(flat: JsonSchema, variants: ReadonlyArray<Input>): JsonSchema {
  if (flat.type !== "object") return flat;
  const op = flat.properties["op"];
  const names = op?.type === "string" ? op.enum ?? [] : [];
  return { anyOf: variants.flatMap((v): Obj[] => {
    const name = String(v.properties?.["op"]?.const);
    const fit = names.includes(name) ? cutTo(flat, v, ["op"]) : undefined;
    if (fit === undefined) return [];
    const properties = Object.fromEntries(Object.entries(fit.properties).filter(([f]) => f !== "op"));
    const required = [...new Set([...(fit.required ?? []), ...(ALWAYS_SAID[name] ?? [])])];
    return [{ type: "object", properties: { [name]: { type: "object", properties, required } }, required: [name] }];
  }) };
}
