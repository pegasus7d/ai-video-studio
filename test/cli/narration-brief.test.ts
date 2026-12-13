import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfile } from "@core/config/load.ts";
import { applyNarration } from "@cli/apply-brief.ts";
import fixtureScript from "@providers/script/fixture.ts";

/**
 * A fixture that carries the owner's narration is spoken word for word: the script
 * stage reads it instead of asking qwen, which writes poor Hindi (ADR 0032). The
 * pictures are still qwen's, in English, one per line — that is the beats stage.
 */
const fixture = (narration?: string): string => {
  const dir = mkdtempSync(join(tmpdir(), "avs-narb-"));
  writeFileSync(join(dir, "topic.txt"), "ants");
  if (narration !== undefined) writeFileSync(join(dir, "narration.txt"), narration);
  return dir;
};

describe("applyNarration", () => {
  test("a narration routes the script to the fixture reader, and Devanagari makes the run Hindi", async () => {
    const profile = await loadProfile("profiles/hybrid-fast.yaml");
    const dir = fixture("एक चींटी पहाड़ नहीं हिला सकती।\nलेकिन एक टीम हिला सकती है।\n");
    const notes = applyNarration(profile, dir);
    expect(profile.route["script"]).toEqual(["fixture"]);
    expect(profile.providers["fixture"]).toMatchObject({ fixtureDir: dir, file: "narration.txt" });
    expect(profile.language).toBe("hi");
    expect(notes.join(" ")).toContain("narration");
    // The beats stage is untouched: qwen still writes the pictures.
    expect(profile.route["beats"]?.[0]).toBe("ollama/qwen-beats");
  });

  test("an English narration leaves the language alone", async () => {
    const profile = await loadProfile("profiles/hybrid-fast.yaml");
    applyNarration(profile, fixture("It rained. Then it stopped.\n"));
    expect(profile.route["script"]).toEqual(["fixture"]);
    expect(profile.language).toBe("en");
  });

  test("--language wins over what the narration looks like", async () => {
    const profile = await loadProfile("profiles/hybrid-fast.yaml");
    applyNarration(profile, fixture(), "fr");
    expect(profile.language).toBe("fr");
    expect(() => applyNarration(profile, fixture(), "Hindi")).toThrow(/ISO 639-1/u);
  });

  test("no narration: the profile's script route stands", async () => {
    const profile = await loadProfile("profiles/hybrid-fast.yaml");
    expect(applyNarration(profile, fixture())).toEqual([]);
    expect(profile.route["script"]?.[0]).toBe("ollama/qwen");
  });
});

describe("the fixture script reader", () => {
  test("reads the file it is pointed at, verbatim", async () => {
    const dir = fixture("एक चींटी पहाड़ नहीं हिला सकती।\nलेकिन एक टीम हिला सकती है।\n");
    const params = fixtureScript.params.parse({ fixtureDir: dir, file: "narration.txt" });
    const out = [];
    for await (const r of fixtureScript.run([{ unitId: "script-0000", inputHash: "h", input: { topic: "ants", targetMinutes: 0.5, sources: "" } }] as never, params, {} as never)) out.push(r);
    expect(out[0]).toMatchObject({ ok: true, out: { body: "एक चींटी पहाड़ नहीं हिला सकती।\nलेकिन एक टीम हिला सकती है।" } });
  });
});
