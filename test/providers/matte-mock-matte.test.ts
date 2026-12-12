import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import provider from "@providers/matte/mock-matte.ts";

/** A person-shaped ellipse, made up: the matte sandwich in seconds, with no model. */
describe("mock/matte", () => {
  test("declares the stage its directory implies", () => {
    expect(provider.meta.stage).toBe("matte");
    expect(provider.meta.id).toBe("mock/matte");
  });

  test("one grey mask video per clip, its coverage per frame", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mock-matte-"));
    const ctx = { artifactPath: (_s: string, u: string, _h: string, ext: string) => join(dir, `${u}.${ext}`) } as never;
    const units = [{ unitId: "matte-0000", inputHash: "h", seed: 0, input: { clipPath: "x.mp4", durationMs: 2000 } }];
    const results = [];
    for await (const r of provider.run(units, provider.params.parse({}), ctx)) results.push(r);
    const r = results[0]!;
    if (!r.ok) throw new Error(r.error);
    expect(existsSync(r.out.maskPath)).toBe(true);
    expect(r.out.coverage).toHaveLength(20);
    expect(r.out.coverage[0]).toBeGreaterThan(0.15);
  });
});
