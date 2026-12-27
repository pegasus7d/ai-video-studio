import { afterEach, describe, expect, test } from "bun:test";
import { chat, NUM_CTX } from "@shared/ollama.ts";

/**
 * Every request must name its own context window.
 *
 * Measured on this machine, 2026-12-11, the 7B the brain replaced, through Ollama 0.40.17 with
 * no `num_ctx` set: a prompt of ~2.9k tokens arrived whole; at ~5k the daemon silently
 * dropped the FRONT of it and the model answered confidently from the middle. Nothing
 * errored. A passphrase placed at the top of the prompt was simply gone.
 *
 * That is the worst failure shape this project has: no exception, no log line, a
 * plausible wrong answer. Every instruction we write lives at the top of the prompt —
 * so the first thing a long prompt loses is the rules it is judged by.
 *
 * `num_ctx` is therefore stated on every call, like `keep_alive`, rather than left to
 * a daemon default that is version-dependent and invisible.
 */
const real = globalThis.fetch;
const captured: Array<Record<string, unknown>> = [];

function stub(payload: unknown): void {
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    captured.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return new Response(JSON.stringify(payload), { status: 200 });
  }) as typeof fetch;
}

const options = (i = 0): Record<string, unknown> =>
  (captured[i]?.["options"] ?? {}) as Record<string, unknown>;

afterEach(() => { globalThis.fetch = real; captured.length = 0; });

describe("num_ctx", () => {
  test("chat states one, so the top of a long prompt is never silently dropped", async () => {
    stub({ message: { content: "hi" } });
    await chat({ model: "m", prompt: "p" });
    expect(options()["num_ctx"]).toBe(NUM_CTX);
  });

  test("the default clears the window where truncation was measured", () => {
    // ~2.9k tokens arrived; ~5k did not. Anything at or below 4096 reproduces the bug.
    expect(NUM_CTX).toBeGreaterThan(4096);
  });

  test("a caller that needs a bigger window can ask for one", async () => {
    stub({ message: { content: "hi" } });
    await chat({ model: "m", prompt: "p", numCtx: 32768 });
    expect(options()["num_ctx"]).toBe(32768);
  });

  test("the window is bounded, because KV cache is charged against the 11 GB budget", () => {
    // The brain's weights already want the whole budget, and the Governor believes the
    // number its providers declare: a longer window is memory nobody accounted for.
    expect(NUM_CTX).toBeLessThanOrEqual(16384);
  });
});
