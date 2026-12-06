import { afterEach, describe, expect, test } from "bun:test";
import { chat, type JsonSchema } from "@shared/ollama.ts";

/**
 * `enum` in the schema we send to Ollama.
 *
 * Without it a model cannot be CONSTRAINED to a closed set, and every plan that
 * depends on structured output is blocked: an intent router that must pick one of
 * eight kinds, an edit op that must pick one of five verbs, a motion preset that
 * must be one of five names. Ollama's `format` accepts full JSON Schema, so this was
 * never a server limitation — only our type being too narrow to express it.
 *
 * The test that matters is the last one: a schema must reach the daemon UNCHANGED.
 * A field quietly dropped in serialisation is a constraint the model never saw, and
 * the symptom is a plausible answer outside the enum.
 */
const real = globalThis.fetch;
let sent: Record<string, unknown> = {};

function stub(): void {
  globalThis.fetch = (async (_u: string, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return new Response(JSON.stringify({ message: { content: "ok" } }), { status: 200 });
  }) as typeof fetch;
}

afterEach(() => { globalThis.fetch = real; sent = {}; });

describe("JsonSchema accepts enum", () => {
  test("a bare string enum type-checks and survives the round trip", async () => {
    stub();
    const schema: JsonSchema = { type: "string", enum: ["cut", "retime", "motion"] };
    await chat({ model: "m", prompt: "p", schema });
    expect((sent["format"] as { enum?: string[] }).enum).toEqual(["cut", "retime", "motion"]);
  });

  test("an enum nested in an object property survives too", async () => {
    stub();
    const schema: JsonSchema = {
      type: "object",
      properties: { op: { type: "string", enum: ["cut", "retime"] } },
      required: ["op"],
    };
    await chat({ model: "m", prompt: "p", schema });
    const format = sent["format"] as { properties: { op: { enum: string[] } } };
    expect(format.properties.op.enum).toEqual(["cut", "retime"]);
  });

  test("an enum inside an array's items survives", async () => {
    stub();
    const schema: JsonSchema = {
      type: "array",
      items: { type: "string", enum: ["zoomIn", "zoomOut", "still"] },
    };
    await chat({ model: "m", prompt: "p", schema });
    expect((sent["format"] as { items: { enum: string[] } }).items.enum).toEqual(
      ["zoomIn", "zoomOut", "still"],
    );
  });

  test("a schema without an enum is unchanged — this must not alter existing callers", async () => {
    // outlineWithRetry and the beats provider both send schemas today.
    stub();
    const schema: JsonSchema = {
      type: "object",
      properties: { title: { type: "string" } },
      required: ["title"],
    };
    await chat({ model: "m", prompt: "p", schema });
    expect(sent["format"]).toEqual(schema);
  });

  test("the whole schema reaches the daemon byte-identical", async () => {
    // The real risk is a field dropped in serialisation: a constraint the model never
    // saw, surfacing later as a plausible answer outside the enum.
    stub();
    const schema: JsonSchema = {
      type: "object",
      properties: {
        intent: { type: "string", enum: ["generate", "edit", "render"], description: "what to do" },
        shot: { type: "integer" },
      },
      required: ["intent"],
    };
    await chat({ model: "m", prompt: "p", schema });
    expect(sent["format"]).toEqual(schema);
  });
});
