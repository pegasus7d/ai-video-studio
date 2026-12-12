import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import folder from "@providers/image/local-folder.ts";
import { solidPng } from "@shared/png.ts";

/**
 * A router that decided a beat carries several of the person's pictures hands
 * them over as a list. Every one is copied into the store, the first as the
 * beat's picture and the rest as `morePaths`, which compose turns into shots.
 */
describe("local/folder with a list assigned to a beat", () => {
  test("copies each picture and reports the extras", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-lf-"));
    const store = mkdtempSync(join(tmpdir(), "avs-lf-store-"));
    for (const n of ["a.png", "b.png", "c.png"]) writeFileSync(join(dir, n), solidPng(32, 18, { r: 9, g: 9, b: 9 }));
    const ctx = {
      artifactPath: (_s: string, unit: string, hash: string, ext: string) => join(store, `${unit}-${hash}.${ext}`),
      report: () => {},
    };
    const params = folder.params.parse({
      dir, assign: { "image-0000": [join(dir, "b.png"), join(dir, "c.png"), join(dir, "a.png")] },
    });
    const units = [{ unitId: "image-0000", inputHash: "h0", input: { prompt: "x", width: 32, height: 18 } }];
    const out = [];
    for await (const r of folder.run(units as never, params, ctx as never)) out.push(r);

    const r = out[0] as unknown as { ok: boolean; paths: string[]; out: { imagePath: string; morePaths?: string[] } };
    expect(r.ok).toBe(true);
    expect(r.out.morePaths).toHaveLength(2);
    expect(r.paths).toHaveLength(3);
    for (const p of r.paths) expect(existsSync(p)).toBe(true);
    expect(new Set(r.paths).size).toBe(3);
  });
});
