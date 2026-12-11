import { describe, expect, test, afterEach } from "bun:test";
import { eraFor } from "@shared/era.ts";

/**
 * The call that decides every image in the film must be in the trace.
 *
 * It was not. `eraFor` asked a model what century a film is set in, the answer led
 * the style of every image, and nothing recorded the prompt or the reply — while the
 * comment ten lines from where it was wired says "a decision that changes what the
 * video looks like must be explainable afterwards".
 *
 * An unrecorded model call is worse than a missing feature: the film changes and
 * `avs trace --llm` says the run made three calls, which is a lie you can read.
 */
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

const says = (content: unknown): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }))
  ) as unknown as typeof fetch;
};

describe("what the trace gets", () => {
  test("the call is handed to the recorder, with what was asked and answered", async () => {
    says({ era: "Roman Period" });
    const seen: Array<{ purpose: string; prompt: string; response: string }> = [];
    await eraFor("How a Roman aqueduct carried water", "m", (c) => seen.push(c));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.purpose).toBe("era");
    expect(seen[0]?.prompt).toContain("Roman aqueduct");
    expect(seen[0]?.response).toContain("Roman Period");
  });

  test("a topic nobody asked about records nothing, rather than an empty call", async () => {
    const seen: unknown[] = [];
    await eraFor("   ", "m", () => seen.push(1));
    expect(seen).toEqual([]);
  });

  test("a failed call records nothing and still yields no era", async () => {
    globalThis.fetch = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    const seen: unknown[] = [];
    expect(await eraFor("anything", "m", () => seen.push(1))).toBe("");
    expect(seen).toEqual([]);
  });

  test("no recorder is fine — the CLI has one, a test need not", async () => {
    says({ era: "" });
    expect(await eraFor("x", "m")).toBe("");
  });
});
