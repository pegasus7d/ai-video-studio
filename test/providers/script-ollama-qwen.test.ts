import { describe, expect, test } from "bun:test";
import provider from "@providers/script/ollama-qwen.ts";

describe("ollama/qwen", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("script");
    expect(provider.meta.id).toBe("ollama/qwen");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // TODO: assert this provider's own behaviour — one result per unit, and what it
  // produces. The registry-sync and contract tests cover only the shape.
});
