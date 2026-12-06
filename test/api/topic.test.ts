import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFixture } from "@api/fixture-dir.ts";

/**
 * A chat has to accept "make a video about X, here are my notes".
 *
 * Today it cannot: ui/src/App.tsx hard-codes `fixtures: "fixtures/spiderman"` and
 * SpawnOptions has no topic or sources at all. Every video this project has produced
 * has been about one of the two directories under fixtures/, which is why they have
 * all been about Spider-Man or Everest.
 *
 * A typed topic becomes a fixture directory on disk, because that is the shape the
 * whole pipeline already reads — the script provider grounds against sources.md and
 * the CLI resolves a fixtureDir. Inventing a second channel for the same thing would
 * be the drift this repo keeps paying for.
 */
const tmp = (): string => mkdtempSync(join(tmpdir(), "avs-fx-"));

describe("writeFixture", () => {
  test("writes the topic where the CLI looks for it", async () => {
    const dir = join(tmp(), "f");
    await writeFixture(dir, { topic: "The last climb of Mallory and Irvine" });
    expect(readFileSync(join(dir, "topic.txt"), "utf8")).toBe("The last climb of Mallory and Irvine");
  });

  test("writes notes to sources.md, which is what grounds the script", () => {
    // Without grounding a local model invents history confidently — the single
    // product risk docs/experiments.md records.
    const dir = join(tmp(), "f");
    return writeFixture(dir, { topic: "t", sources: "- he was 37\n- it was 1924" }).then(() => {
      expect(readFileSync(join(dir, "sources.md"), "utf8")).toContain("1924");
    });
  });

  test("omits sources.md entirely when there are none, rather than writing an empty file", async () => {
    // An empty sources.md is not the same as no sources: the script provider switches
    // grounding on when the string is non-empty.
    const dir = join(tmp(), "f");
    await writeFixture(dir, { topic: "t" });
    expect(existsSync(join(dir, "sources.md"))).toBe(false);
  });

  test("never writes script.txt — the script is generated, not supplied", async () => {
    const dir = join(tmp(), "f");
    await writeFixture(dir, { topic: "t", sources: "x" });
    expect(existsSync(join(dir, "script.txt"))).toBe(false);
  });

  test("trims, because a pasted topic carries whitespace", async () => {
    const dir = join(tmp(), "f");
    await writeFixture(dir, { topic: "  spaced  " });
    expect(readFileSync(join(dir, "topic.txt"), "utf8")).toBe("spaced");
  });

  test("refuses an empty topic rather than making a nameless video", async () => {
    await expect(writeFixture(join(tmp(), "f"), { topic: "   " })).rejects.toThrow(/topic/iu);
  });
});
