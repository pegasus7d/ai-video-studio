import { describe, expect, test } from "bun:test";
import { cpSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { aspectOf, blockFilesHash, fitsCanvas, loadBlocks } from "@core/block.ts";

/**
 * The block directory as the rest of the system reads it (ADR 0022).
 */
describe("blocks", () => {
  test("the motion blocks (S5) and the demo blocks (S8) load", () => {
    const ids = [...loadBlocks().keys()];
    for (const id of ["bar-chart", "list-reveal", "lower-third", "quote", "stat-counter", "title-card",
      "callout", "cursor", "focus-zoom", "table-card", "pill-tag", "brand-plate"]) expect(ids).toContain(id);
  });

  test("a canvas is named by its aspect; an `any` block fits every one", () => {
    expect(["16:9", "9:16", "1:1", "other"]).toEqual([[1920, 1080], [1080, 1920], [1080, 1080], [1000, 300]]
      .map(([width, height]) => aspectOf({ width: width as number, height: height as number })));
    const quote = loadBlocks().get("quote")?.manifest;
    expect(quote !== undefined && fitsCanvas(quote, { width: 1000, height: 300 })).toBe(true);
  });

  test("editing a block's files changes the hash a render is keyed by; another block's does not", () => {
    // Without it, a fixed block would be drawn from a render cached before the fix.
    const root = mkdtempSync(join(tmpdir(), "avs-bhash-"));
    cpSync("compositions/blocks", root, { recursive: true });
    const before = blockFilesHash(["quote"], root);
    writeFileSync(join(root, "title-card", "block.html"), "changed");
    expect(blockFilesHash(["quote"], root)).toBe(before);
    writeFileSync(join(root, "quote", "block.html"), "changed");
    expect(blockFilesHash(["quote"], root)).not.toBe(before);
  });

  test("a block with a bake is keyed by the bake's code too", () => {
    // The bake is half of what a reactive block draws; fixing it must re-render.
    expect(loadBlocks().get("star-particles")?.manifest.bake).toBe("particles");
    const root = mkdtempSync(join(tmpdir(), "avs-bhash-"));
    cpSync("compositions/blocks", root, { recursive: true });
    expect(blockFilesHash(["star-particles"], root)).not.toBe(blockFilesHash(["star-particles"], root, () => "changed"));
  });
});
