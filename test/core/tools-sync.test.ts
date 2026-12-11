import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { z } from "zod";
import { allTools, toolNamed } from "@core/tool-registry.ts";

/**
 * The barrel and the folder agree, and every tool is safe to hand a model.
 *
 * `registry-sync.test.ts` does this for providers; a tool that is on disk but not in
 * the barrel is unreachable at run time, and a tool that is unreachable is worse than
 * absent — it is a verb a director reads about in a pack and cannot call.
 */
describe("the barrel and the folder", () => {
  test("every file under src/tools/ is registered", () => {
    const onDisk = readdirSync("src/tools")
      .filter((f) => f.endsWith(".ts"))
      .map((f) => f.replace(/\.ts$/u, "").replaceAll("-", "_"))
      .sort();
    expect(allTools().map((t) => t.meta.name).sort()).toEqual(onDisk);
  });

  test("names are unique, because a name is the enum value a model picks", () => {
    const names = allTools().map((t) => t.meta.name);
    expect(new Set(names).size).toBe(names.length);
  });

  test("a name that does not exist comes back undefined rather than throwing", () => {
    expect(toolNamed("no_such_tool")).toBeUndefined();
  });
});

describe("what makes a tool safe to offer a model", () => {
  /**
   * A misspelled argument must be an error, not a silent default. `z.object` strips
   * unknown keys: `{shots: 2}` for `{shot: 2}` would vanish, the tool would run on
   * defaults, and a plausible wrong answer would come back with nothing to show it
   * was ignored. That is the same silent-wrong shape as the truncated prompt.
   */
  test("every tool refuses an argument it does not know", () => {
    for (const tool of allTools()) {
      const res = tool.input.safeParse({ __definitely_not_a_field__: 1 });
      expect(`${tool.meta.name}: ${res.success ? "accepted" : "refused"}`)
        .toBe(`${tool.meta.name}: refused`);
    }
  });

  test("every tool's input serialises to JSON Schema, which is how a host reads it", () => {
    for (const tool of allTools()) {
      expect(() => z.toJSONSchema(tool.input)).not.toThrow();
    }
  });

  test("a tool offered to the local caller has a flat input: no nested objects", () => {
    for (const tool of allTools().filter((t) => t.meta.local)) {
      const schema = z.toJSONSchema(tool.input) as {
        properties?: Record<string, { type?: string }>;
      };
      for (const [field, spec] of Object.entries(schema.properties ?? {})) {
        expect(`${tool.meta.name}.${field}: ${spec.type ?? "?"}`)
          .not.toBe(`${tool.meta.name}.${field}: object`);
      }
    }
  });

  test("a tool that reads never costs minutes, and one that costs minutes mutates", () => {
    for (const tool of allTools()) {
      if (!tool.meta.mutates) {
        expect(`${tool.meta.name}: ${tool.meta.costs}`).toBe(`${tool.meta.name}: ms`);
      }
    }
  });
});
