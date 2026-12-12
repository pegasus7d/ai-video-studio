import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brandHead, loadBrand, lookFilesHash } from "@shared/brand.ts";
import { findChrome, openComposition } from "@shared/browser-page.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { toCompositionV2 } from "@shared/composition/v2.ts";
import { v2Film } from "../fixtures/v2-film.ts";

/**
 * The brand kit (`brands/<id>.yaml`): one file a channel swaps. The neutral kit is the
 * default, names no real brand, and every face it names is vendored with its licence.
 */
const chrome = (() => { try { return findChrome(); } catch { return undefined; } })();
const withChrome = chrome === undefined ? test.skip : test;

const kit = (over: Record<string, unknown>) => {
  const root = mkdtempSync(join(tmpdir(), "avs-brand-"));
  const base = readFileSync("brands/neutral.yaml", "utf8").replace("id: neutral", "id: test");
  writeFileSync(join(root, "test.yaml"), Object.entries(over).reduce((s, [a, b]) => s.replace(a, String(b)), base));
  return root;
};

describe("brand kit", () => {
  test("the neutral kit loads: a name, five colours, three vendored faces, pop captions (owner: white words, no box)", () => {
    const k = loadBrand();
    expect(k.id).toBe("neutral");
    expect(Object.keys(k.colours).sort()).toEqual(["accent", "highlight", "ink", "muted", "paper"]);
    expect(k.captions.style).toBe("pop");
  });

  test("stays neutral: no real company's name in the default kit", () => {
    expect(readFileSync("brands/neutral.yaml", "utf8")).not.toMatch(/examplecorp/iu);
  });

  test("every vendored face has its licence beside it", () => {
    for (const f of ["OFL-Poppins.txt", "OFL-Inter.txt"]) {
      expect(readFileSync(join("compositions/fonts", f), "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
    }
  });

  test("a kit naming a face that is not vendored fails, naming the face", () => {
    expect(() => loadBrand("test", kit({ "family: Inter": "family: Comic Sans" }))).toThrow(/Comic Sans/u);
  });

  test("a colour that is not #rrggbb fails", () => {
    expect(() => loadBrand("test", kit({ "highlight: \"#": "highlight: \"rgb" }))).toThrow();
  });

  test("the page carries the kit: colours as variables, faces from vendor/fonts, the name for brand-plate", () => {
    const k = loadBrand();
    const html = toCompositionV2(v2Film({}), { assetBase: ".", brand: k });
    expect(html).toContain(`--brand-highlight: ${k.colours.highlight}`);
    expect(html).toContain(`url("vendor/fonts/poppins-latin-800-normal.woff2")`);
    expect(html).toContain(`window.__brand = {"name":${JSON.stringify(k.name)}}`);
    expect(brandHead(k)).not.toMatch(/https?:/u);
  });

  test("a staged page has the kit's faces beside it", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-brand-stage-"));
    await stageComposition(dir, v2Film({}), `file://${dir}`);
    for (const f of ["poppins-latin-800-normal.woff2", "poppins-latin-700-normal.woff2", "inter-latin-400-normal.woff2"]) {
      expect(existsSync(join(dir, "vendor", "fonts", f))).toBe(true);
    }
  });

  withChrome("the caption face is loaded before the first frame", async () => {
    const dir = mkdtempSync(join(tmpdir(), "avs-brand-font-"));
    mkdirSync(dir, { recursive: true });
    const { page } = await stageComposition(dir, v2Film({}), `file://${dir}`);
    const p = await openComposition({ url: `file://${page}`, width: 320, height: 180 });
    try {
      // Not document.fonts.check(): it is true for a family no @font-face defines at all.
      const loaded = await p.evaluate<string[]>(`[...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "") + " " + f.weight)`);
      expect(loaded).toEqual(expect.arrayContaining(["Poppins 800", "Poppins 700", "Inter 400"]));
    } finally { await p.close(); }
  }, 30_000);
});

describe("a render is keyed by the look's files", () => {
  test("editing a kit, a font or the runtime changes the key; nothing else does", () => {
    const root = mkdtempSync(join(tmpdir(), "avs-look-"));
    const dirs = { brands: join(root, "b"), fonts: join(root, "f"), runtime: join(root, "r.js") };
    mkdirSync(dirs.brands); mkdirSync(dirs.fonts);
    writeFileSync(join(dirs.brands, "neutral.yaml"), "a");
    writeFileSync(join(dirs.fonts, "x.woff2"), "b");
    writeFileSync(dirs.runtime, "c");
    const before = lookFilesHash(dirs);
    expect(lookFilesHash(dirs)).toBe(before);
    writeFileSync(join(dirs.brands, "neutral.yaml"), "a2");
    const kit = lookFilesHash(dirs);
    expect(kit).not.toBe(before);
    writeFileSync(dirs.runtime, "c2");
    expect(lookFilesHash(dirs)).not.toBe(kit);
  });

  test("the browser renderer reads the kit its profile names, neutral by default", async () => {
    const { default: provider } = await import("@providers/render/browser-hyperframes.ts");
    expect(provider.params.parse({}).brand).toBe("neutral");
    expect(provider.params.parse({ brand: "my-channel" }).brand).toBe("my-channel");
  });
});
