import { describe, expect, test } from "bun:test";
import provider from "@providers/music/ffmpeg-bed.ts";

describe("ffmpeg/bed", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("music");
    expect(provider.meta.id).toBe("ffmpeg/bed");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // TODO: assert this provider's own behaviour — one result per unit, and what it
  // produces. The registry-sync and contract tests cover only the shape.
});
