import { describe, expect, test } from "bun:test";
import provider from "@providers/matte/mediapipe-selfie.ts";

describe("mediapipe/selfie", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("matte");
    expect(provider.meta.id).toBe("mediapipe/selfie");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // TODO: assert this provider's own behaviour — one result per unit, and what it
  // produces. The registry-sync and contract tests cover only the shape.
});
