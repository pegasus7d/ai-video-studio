import { describe, expect, test } from "bun:test";
import { parseFlags } from "@cli/flags.ts";

/**
 * `--json` printed nothing.
 *
 * The parser read arguments in PAIRS, so a flag with no value was silently
 * dropped and `avs check-film --json` printed the human table. `trace` worked
 * only because it filtered its bare flags out by hand before calling this —
 * a dance every new command has to remember, and the first one that did not
 * shipped broken.
 *
 * A flag followed by another flag, or by nothing, is `true`.
 */
describe("parseFlags", () => {
  test("reads a value", () => {
    expect(parseFlags(["--run", "run_1"])).toEqual({ run: "run_1" });
  });

  test("a bare flag at the end is true", () => {
    expect(parseFlags(["--json"])).toEqual({ json: "true" });
  });

  test("a bare flag before another flag is true", () => {
    expect(parseFlags(["--json", "--run", "run_1"])).toEqual({ json: "true", run: "run_1" });
  });

  test("a bare flag after a pair is true", () => {
    expect(parseFlags(["--run", "run_1", "--json"])).toEqual({ run: "run_1", json: "true" });
  });

  test("several bare flags in a row", () => {
    expect(parseFlags(["--llm", "--full", "--json"]))
      .toEqual({ llm: "true", full: "true", json: "true" });
  });

  test("a negative number is a value, not a flag", () => {
    // `--set providers.x.gainDb -6` must not read -6 as a flag named `6`.
    expect(parseFlags(["--gain", "-6"])).toEqual({ gain: "-6" });
  });

  test("ignores a stray value with no flag in front of it", () => {
    expect(parseFlags(["stray", "--run", "run_1"])).toEqual({ run: "run_1" });
  });

  test("nothing in, nothing out", () => {
    expect(parseFlags([])).toEqual({});
  });
});
