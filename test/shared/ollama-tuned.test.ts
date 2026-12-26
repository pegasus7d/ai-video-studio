import { afterEach, describe, expect, test } from "bun:test";
import { chat, NUM_PREDICT, tuned } from "@shared/ollama.ts";

/**
 * The inference audit, §1: qwen2.5's own generation_config says top_p 0.8, top_k 20 and
 * repetition_penalty 1.05; Ollama's defaults are 0.9, 40 and off. A structured call is
 * asked near-greedily, with its schema in the prompt as well as in `format`.
 */
const real = globalThis.fetch;
const sent: Array<{ options: Record<string, unknown>; messages: Array<{ content: string }>; format?: unknown }> = [];
const answer = (body: object): void => {
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
};
afterEach(() => { globalThis.fetch = real; sent.length = 0; });
const SCHEMA = { type: "object", properties: { moves: { type: "boolean" } }, required: ["moves"] } as const;

describe("tuned", () => {
  test("sends the model card's sampling", async () => {
    answer({ message: { content: "hi" } });
    await chat(tuned({ model: "m", prompt: "p", temperature: 0.7 }));
    expect(sent[0]?.options).toMatchObject({ temperature: 0.7, top_p: 0.8, top_k: 20, repeat_penalty: 1.05 });
    expect(sent[0]?.messages.at(-1)?.content).toBe("p");
  });

  test("a structured call is at most 0.3, and the prompt describes the schema", async () => {
    answer({ message: { content: "{}" } });
    await chat(tuned({ model: "m", prompt: "p", temperature: 0.7, schema: SCHEMA }));
    await chat(tuned({ model: "m", prompt: "p", temperature: 0, schema: SCHEMA }));
    expect(sent.map((s) => s.options["temperature"])).toEqual([0.3, 0]);
    expect(sent[0]?.format).toEqual(SCHEMA);
    expect(sent[0]?.messages.at(-1)?.content).toContain(JSON.stringify(SCHEMA));
  });

  test("an untuned call keeps the daemon's sampling: the editor's evals were measured on it", async () => {
    answer({ message: { content: "hi" } });
    await chat({ model: "m", prompt: "p" });
    expect(sent[0]?.options).not.toHaveProperty("top_p");
  });
});

describe("num_predict", () => {
  test("every call is capped, and a caller can raise it", async () => {
    answer({ message: { content: "hi" } });
    await chat({ model: "m", prompt: "p" });
    await chat({ model: "m", prompt: "p", numPredict: 9000 });
    expect(sent.map((s) => s.options["num_predict"])).toEqual([NUM_PREDICT, 9000]);
  });

  test("an answer cut at the cap is an error, not half an answer", async () => {
    answer({ message: { content: '{"beats": [' }, done_reason: "length" });
    await expect(chat({ model: "m", prompt: "p" })).rejects.toThrow(/num_predict/u);
  });
});
