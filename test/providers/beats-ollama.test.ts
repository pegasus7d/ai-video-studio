import { describe, expect, test } from "bun:test";
import provider from "@providers/beats/ollama-qwen-beats.ts";

describe("ollama/qwen-beats", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("beats");
    expect(provider.meta.id).toBe("ollama/qwen-beats");
  });

  test("is heavy, like every Ollama provider — the daemon holds one model", () => {
    expect(provider.meta.heavy).toBe(true);
    expect(typeof provider.unload).toBe("function");
  });

  test("a style is applied by default, so one run looks like one film", () => {
    expect(provider.params.parse({}).style.length).toBeGreaterThan(0);
  });

  test("params reject a typo rather than silently using the default", () => {
    expect(() => provider.params.parse({ stlye: "noir" })).toThrow();
  });

  test("declares no HF weights — Ollama pulls its own models", () => {
    expect(provider.weights).toBeUndefined();
  });
});
