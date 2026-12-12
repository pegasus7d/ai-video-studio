import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withFixtureImages } from "@cli/fixture-assets.ts";

/**
 * Images attached in the chat have to beat the profile's default directory.
 *
 * Every profile in this repo ships `dir: fixtures/spiderman/images`, which is how
 * "the face the UI uploads is not used anywhere" happened: the upload landed on
 * disk and the image stage went on reading a directory of Spider-Man stills. A run
 * that brought its own images is a run that means them.
 */
const fixtureWith = (names: string[]): string => {
  const dir = join(mkdtempSync(join(tmpdir(), "avs-fa-")), "fixture");
  if (names.length > 0) mkdirSync(join(dir, "images"), { recursive: true });
  else mkdirSync(dir, { recursive: true });
  for (const n of names) writeFileSync(join(dir, "images", n), "x");
  return dir;
};

describe("withFixtureImages", () => {
  test("points every supplied-image directory at the run's own images", () => {
    const dir = fixtureWith(["peter-parker.jpg"]);
    const providers: Record<string, Record<string, unknown>> = {
      "hybrid/photo-or-generate": { dir: "fixtures/spiderman/images", threshold: 0.62 },
      "local/folder": { dir: "fixtures/spiderman/images" },
    };
    withFixtureImages(providers, dir);
    expect(providers["hybrid/photo-or-generate"]?.["dir"]).toBe(join(dir, "images"));
    expect(providers["local/folder"]?.["dir"]).toBe(join(dir, "images"));
  });

  test("and at the generator's reference images, so a face can steer generation too", () => {
    const dir = fixtureWith(["peter-parker.jpg"]);
    const providers: Record<string, Record<string, unknown>> = {
      "mlx/flux2-klein": { referenceDir: "", steps: 4 },
    };
    withFixtureImages(providers, dir);
    expect(providers["mlx/flux2-klein"]?.["referenceDir"]).toBe(join(dir, "images"));
  });

  test("a photo router whose profile names no dir still gets them (fdb5d27 dropped every dir)", () => {
    const dir = fixtureWith(["rocket.png"]);
    const providers: Record<string, Record<string, unknown>> = {
      "hybrid/photo-or-generate": { photoProvider: "local/folder", match: "embedding" },
    };
    expect(withFixtureImages(providers, dir)).toBe(true);
    expect(providers["hybrid/photo-or-generate"]?.["dir"]).toBe(join(dir, "images"));
  });

  test("leaves every other setting alone", () => {
    const dir = fixtureWith(["a.png"]);
    const providers: Record<string, Record<string, unknown>> = {
      "hybrid/photo-or-generate": { dir: "old", threshold: 0.62, match: "embedding" },
    };
    withFixtureImages(providers, dir);
    expect(providers["hybrid/photo-or-generate"]?.["threshold"]).toBe(0.62);
    expect(providers["hybrid/photo-or-generate"]?.["match"]).toBe("embedding");
  });

  test("a run with no images of its own keeps the profile's directory", () => {
    // Most runs are typed topics with nothing attached, and they must still work.
    const dir = fixtureWith([]);
    const providers: Record<string, Record<string, unknown>> = {
      "hybrid/photo-or-generate": { dir: "fixtures/spiderman/images" },
    };
    expect(withFixtureImages(providers, dir)).toBe(false);
    expect(providers["hybrid/photo-or-generate"]?.["dir"]).toBe("fixtures/spiderman/images");
  });

  test("an images directory holding no images is not images", () => {
    const dir = fixtureWith([]);
    mkdirSync(join(dir, "images"), { recursive: true });
    writeFileSync(join(dir, "images", "notes.txt"), "x");
    const providers: Record<string, Record<string, unknown>> = { "local/folder": { dir: "old" } };
    expect(withFixtureImages(providers, dir)).toBe(false);
    expect(providers["local/folder"]?.["dir"]).toBe("old");
  });

  test("says it changed something, so the run log can record why", () => {
    const dir = fixtureWith(["a.png"]);
    expect(withFixtureImages({ "local/folder": { dir: "old" } }, dir)).toBe(true);
  });
});
