import { describe, expect, test } from "bun:test";
import { makeContext } from "@pipeline/context.ts";
import { Profile } from "@core/config/profile.schema.ts";
import type { Db } from "@core/db/client.ts";

/**
 * A policy provider reaches its delegate through ctx.providersFor and must hand it the
 * profile's settings too. Before ctx.paramsFor existed the hybrid router called
 * `params.parse({})`, so a profile could set genScale on mlx/flux2-klein and the sidecar
 * would generate at full canvas size anyway. Nothing failed — the images were simply the
 * wrong size, which is invisible until someone measures one.
 */
const profile = Profile.parse({
  id: "t",
  route: { image: ["hybrid/photo-or-generate"] },
  providers: {
    "mlx/flux2-klein": { steps: 4, genScale: 0.67 },
    "hybrid/photo-or-generate": { dir: "fixtures/x" },
  },
});

const ctx = makeContext(
  {
    db: {} as Db, profile, runId: "r", projectId: "p",
    format: { id: "f", canvas: { width: 1920, height: 1080, fps: 30 }, container: "mp4" },
    workDir: "/tmp/x", artifactsDir: "/tmp/x", seed: 0, topic: "t", targetMinutes: 1,
  },
  { stage: () => "image", provider: () => "hybrid/photo-or-generate", note: () => {} },
);

describe("ctx.paramsFor", () => {
  test("hands back what the profile wrote for a delegate", () => {
    expect(ctx.paramsFor("mlx/flux2-klein")).toEqual({ steps: 4, genScale: 0.67 });
  });

  test("a provider the profile does not configure gets an empty block, not undefined", () => {
    expect(ctx.paramsFor("mock/image")).toEqual({});
  });

  test("the router's own params are reachable the same way", () => {
    expect(ctx.paramsFor("hybrid/photo-or-generate")).toEqual({ dir: "fixtures/x" });
  });
});

describe("what the delegate ends up parsing", () => {
  // The merge the hybrid router performs: profile block first, router overrides after.
  const merged = (id: string, overrides: Record<string, unknown>): Record<string, unknown> =>
    ({ ...ctx.paramsFor(id), ...overrides });

  test("the profile's genScale survives into the delegate's params", () => {
    expect(merged("mlx/flux2-klein", {})["genScale"]).toBe(0.67);
  });

  test("a router override wins over the profile, so `assign` cannot be overwritten", () => {
    const out = merged("mlx/flux2-klein", { genScale: 1 });
    expect(out["genScale"]).toBe(1);
    expect(out["steps"]).toBe(4);
  });
});
