import { describe, expect, test, afterEach } from "bun:test";
import { z } from "zod";
import { defineTool, erase } from "@core/tool.ts";
import { localModel } from "@shared/local-director.ts";

/**
 * The adapter between a 7B and the loop.
 *
 * It does two jobs and nothing else: constrain the answer with the schema built from
 * the registry, and turn whatever comes back into an `Answer`. Everything the model
 * could get wrong beyond that is the loop's problem, deliberately — the adapter is
 * the one place that must never throw, because a throw here is a turn that produced
 * nothing and said nothing.
 */
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

const says = (content: unknown): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }))
  ) as unknown as typeof fetch;
};

const kit = [erase(defineTool({
  meta: { name: "check_film", mutates: false, costs: "ms", local: true, summary: "x" },
  input: z.strictObject({ run: z.string().optional() }),
  output: z.strictObject({}), run: () => ({}),
}))];

const ask = (system = "s") => localModel({ system, tools: kit, model: "m" });

describe("what it makes of an answer", () => {
  test("a tool call comes through", async () => {
    says({ tool: "check_film", args: { run: "run_a" } });
    expect(await ask()("x")).toEqual({ tool: "check_film", args: { run: "run_a" } });
  });

  test("a question comes through", async () => {
    says({ ask: "Which part drags?" });
    expect(await ask()("x")).toEqual({ ask: "Which part drags?" });
  });

  test("an empty object is done, which the loop then judges", async () => {
    says({});
    expect(await ask()("x")).toEqual({ done: true });
  });
});

describe("what it does when the model misbehaves", () => {
  test("text that is not JSON is `done`, never a throw", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: { content: "I think shot 3 is too long." } }))
    ) as unknown as typeof fetch;
    expect(await ask()("x")).toEqual({ done: true });
  });

  test("a daemon that is not there is `done`, so the turn ends rather than hangs", async () => {
    globalThis.fetch = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
    expect(await ask()("x")).toEqual({ done: true });
  });
});

describe("what it sends", () => {
  test("the schema constrains the answer, with only local tools in the enum", async () => {
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_u: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ message: { content: "{}" } }));
    }) as unknown as typeof fetch;
    await ask()("x");
    const format = sent[0]?.["format"] as { anyOf: Array<{ properties: { tool?: { enum: string[] } } }> };
    expect(format.anyOf.flatMap((b) => b.properties.tool?.enum ?? [])).toEqual(["check_film"]);
  });

  test("the pack's instruction is the system half, not folded into the prompt", async () => {
    const sent: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (_u: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ message: { content: "{}" } }));
    }) as unknown as typeof fetch;
    await ask("YOU ARE A DIRECTOR")("the film so far");
    const messages = sent[0]?.["messages"] as Array<{ role: string; content: string }>;
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("YOU ARE A DIRECTOR");
    expect(messages[1]?.content).toContain("the film so far");
  });
});
