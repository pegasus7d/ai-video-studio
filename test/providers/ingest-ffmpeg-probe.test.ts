import { describe, expect, test } from "bun:test";
import provider from "@providers/ingest/ffmpeg-probe.ts";

describe("ffmpeg/probe", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("ingest");
    expect(provider.meta.id).toBe("ffmpeg/probe");
  });

  test("reports whether it can run", async () => {
    expect(typeof (await provider.isAvailable()).ok).toBe("boolean");
  });

  // Its behaviour on real clips (probe, copy, one result per unit): compose-footage.test.ts.
});
