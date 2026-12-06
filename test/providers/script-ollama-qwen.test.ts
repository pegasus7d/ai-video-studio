import { describe, expect, test } from "bun:test";
import provider from "@providers/script/ollama-qwen.ts";

/**
 * Behaviour that must hold without a daemon. Generation itself is exercised by running
 * the `scripted` profile; asserting on an LLM's prose in CI would be a flaky test of
 * someone else's model.
 */
describe("ollama/qwen", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("script");
    expect(provider.meta.id).toBe("ollama/qwen");
    expect(provider.meta.backend).toBe("ollama");
  });

  test("is heavy and declares the memory /api/ps reports", () => {
    // ADR 0006's whole argument: 4.8 GB resident alongside FLUX's measured 6.03 GB is
    // ~11 GB on a 16 GB machine. If this stops being heavy, that reasoning breaks.
    expect(provider.meta.heavy).toBe(true);
    expect(provider.meta.ramGB).toBeCloseTo(4.8, 1);
  });

  test("implements unload, which is the only way to release an Ollama model", () => {
    // Ollama owns its own residency (ADR 0006). Without unload the Governor's lease
    // ends while the model is still holding memory it cannot see.
    expect(typeof provider.unload).toBe("function");
  });

  test("declares no HF weights — an Ollama model is Ollama's to pull", () => {
    // weights() feeds `doctor --fetch`, which runs `hf download`. Returning an Ollama
    // tag here would have it try to fetch "ollama:qwen2.5:7b-instruct" from HuggingFace.
    expect(provider.weights).toBeUndefined();
  });

  test("params default to a usable config and reject a typo", () => {
    const params = provider.params.parse({});
    expect(params.model).toContain("qwen");
    expect(params.revise).toBe(true);
    expect(() => provider.params.parse({ temperatur: 0.5 })).toThrow();
  });

  test("temperature is bounded, so a profile cannot ask for nonsense", () => {
    expect(() => provider.params.parse({ temperature: 5 })).toThrow();
    expect(() => provider.params.parse({ temperature: -1 })).toThrow();
  });

  test("reports unavailable with an actionable reason when the daemon is down", async () => {
    const saved = process.env["OLLAMA_HOST"];
    process.env["OLLAMA_HOST"] = "http://127.0.0.1:1";
    try {
      const result = await provider.isAvailable();
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain("ollama serve");
    } finally {
      if (saved === undefined) delete process.env["OLLAMA_HOST"];
      else process.env["OLLAMA_HOST"] = saved;
    }
  });
});
