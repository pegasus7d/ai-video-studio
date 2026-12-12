import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { decisionSchema, INJECTED } from "@core/decision.ts";
import { allTools } from "@core/tool-registry.ts";
import { ORACLE } from "../../evals/edit/cases.ts";
import { ORACLE as CLIP_ORACLE } from "../../evals/clip-edit/cases.ts";

/**
 * A local tool's required arguments must be SAYABLE.
 *
 * This exists because of a measured failure. `propose_edit` requires `ops` and
 * `facts`; the decision schema offered neither, so the editor agent could not make a
 * single valid call — and the eval dutifully reported 35% as if that were a fact
 * about qwen. It was a fact about the schema. Round one made the identical mistake
 * with the retime floor, and the lesson did not survive into the next harness.
 *
 * So: every required field of every local tool is either a property the model may
 * fill, or on the list the loop fills in for it. A field that is neither is a tool
 * no local director can call, and that is now a failing test rather than a number.
 */
/**
 * Required AND without a default. A field the tool fills in itself was never the
 * model's to say — zod emits those as `required` with a `default`, and counting them
 * would be the mirror of the bug this file exists for: demanding of a model
 * something nobody needed it to provide.
 */
const required = (tool: { input: z.ZodType<unknown> }): string[] => {
  const schema = z.toJSONSchema(tool.input) as {
    required?: string[];
    properties?: Record<string, { default?: unknown }>;
  };
  return (schema.required ?? [])
    .filter((f) => schema.properties?.[f]?.default === undefined);
};

describe("every local tool can actually be called", () => {
  const schema = decisionSchema(allTools()) as unknown as {
    properties: { args: { properties: Record<string, unknown> } };
  };
  const sayable = new Set(Object.keys(schema.properties.args.properties));

  for (const tool of allTools().filter((t) => t.meta.local)) {
    test(`${tool.meta.name}: every required argument is sayable or injected`, () => {
      for (const field of required(tool)) {
        const known = sayable.has(field) || (INJECTED as ReadonlyArray<string>).includes(field);
        expect(`${tool.meta.name}.${field}: ${known ? "reachable" : "UNSAYABLE"}`)
          .toBe(`${tool.meta.name}.${field}: reachable`);
      }
    });
  }
});

describe("what the loop fills in rather than asking for", () => {
  test("the things only the caller knows are injected, not demanded of the model", () => {
    // Which run, and what the shots are, are facts the caller already holds. Making
    // a 7B echo a 14-shot array back is tokens spent on transcription, and a
    // transcription error becomes a refusal it cannot understand.
    expect(INJECTED).toContain("run");
    expect(INJECTED).toContain("facts");
    expect(INJECTED).toContain("instruction");
  });

  test("nothing injected is also offered, or the model's value would be overwritten", () => {
    const schema = decisionSchema(allTools()) as unknown as {
      properties: { args: { properties: Record<string, unknown> } };
    };
    for (const field of INJECTED) {
      expect(`${field}: ${field in schema.properties.args.properties}`)
        .toBe(`${field}: false`);
    }
  });
});

describe("every reference answer is sayable (plan 07 E9.2)", () => {
  // The oracle scoring 100 % proves the tools accept its answers; this proves a model
  // could have SAID them. An answer the schema cannot carry is the 35 % bug again.
  const item = (decisionSchema(allTools()) as unknown as {
    properties: { args: { properties: { ops: { items: { properties: Record<string, { enum?: unknown[] }> } } } } };
  }).properties.args.properties.ops.items.properties;

  const clipItem = (decisionSchema(allTools(), { vocabulary: "clips" }) as unknown as {
    properties: { args: { properties: { ops: { items: { properties: Record<string, { enum?: unknown[] }> } } } } };
  }).properties.args.properties.ops.items.properties;
  const cases = [
    ...ORACLE.map((a) => ({ corpus: "edit", a, item })),
    ...CLIP_ORACLE.map((a) => ({ corpus: "clip-edit", a, item: clipItem })),
  ].filter(({ a }) => a.ops !== undefined);

  for (const { corpus, a: answer, item } of cases) {
    test(`${corpus}: "${answer.u}"`, () => {
      for (const op of answer.ops ?? []) {
        for (const [field, value] of Object.entries(op)) {
          const allowed = item[field]?.enum;
          const sayable = field in item && (allowed === undefined || allowed.includes(value));
          expect(`${field}=${String(value)}: ${sayable ? "sayable" : "UNSAYABLE"}`)
            .toBe(`${field}=${String(value)}: sayable`);
        }
      }
    });
  }
});
