import { afterEach, describe, expect, test } from "bun:test";
import { chat, KEEP_ALIVE } from "@shared/ollama.ts";
import { embed } from "@shared/ollama-embed.ts";

/**
 * Every request must name its own keep_alive.
 *
 * The Governor sends evict in a finally block, which a KILLED process never reaches.
 * An evening of interrupted renders left Ollama holding 9.5 GB with nothing running,
 * and the machine at ~1 GB free — because chat and embed sent no keep_alive at all and
 * the model's lifetime was whatever the daemon happened to default to.
 *
 * A bounded TTL on every call makes a killed run self-healing: the weights go on their
 * own, with no cleanup code to miss.
 */
const real = globalThis.fetch;
const captured: Array<Record<string, unknown>> = [];

function stub(payload: unknown): void {
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    captured.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return new Response(JSON.stringify(payload), { status: 200 });
  }) as typeof fetch;
}

afterEach(() => { globalThis.fetch = real; captured.length = 0; });

describe("keep_alive", () => {
  test("chat sends one, so a killed run does not strand the model", async () => {
    stub({ message: { content: "hi" } });
    await chat({ model: "m", prompt: "p" });
    expect(captured[0]?.["keep_alive"]).toBe(KEEP_ALIVE);
  });

  test("embed sends one too — nomic stays resident otherwise", async () => {
    stub({ embeddings: [[0.1]] });
    await embed("nomic-embed-text", ["a"]);
    expect(captured[0]?.["keep_alive"]).toBe(KEEP_ALIVE);
  });

  test("the TTL is bounded and short enough to matter after a kill", () => {
    // Long enough that consecutive calls in one stage do not reload 4.8 GB; short
    // enough that an abandoned model is gone in minutes rather than never.
    expect(KEEP_ALIVE).toMatch(/^\d+m$/u);
    expect(Number(KEEP_ALIVE.replace("m", ""))).toBeLessThanOrEqual(5);
  });

  test("a caller may override it, for a stage that pauses longer than the default", async () => {
    stub({ message: { content: "hi" } });
    await chat({ model: "m", prompt: "p", keepAlive: "30s" });
    expect(captured[0]?.["keep_alive"]).toBe("30s");
  });
});
