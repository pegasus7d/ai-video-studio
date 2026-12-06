import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Every colour a component asks for must exist in the theme.
 *
 * Tailwind does not fail on an unknown colour — `bg-popover` with no
 * `--color-popover` defined simply emits nothing, and the element renders with no
 * background at all. That is how the conversation menu shipped transparent, with
 * the rows underneath showing through its text; it passed every unit test and was
 * wrong the moment anyone opened it. A second one, `border-warning`, had been
 * sitting in the editor page unnoticed.
 *
 * This is the gate that turns a silent miss into a failing test.
 */
const SRC = new URL("../", import.meta.url).pathname;
const CSS = readFileSync(join(SRC, "index.css"), "utf8");

/** Tailwind ships these regardless of the theme. */
const BUILT_IN = new Set(["transparent", "current", "inherit", "black", "white"]);

/**
 * Suffixes that share the prefix grammar without naming a colour: `text-xs` is a
 * size, `border-t` is a side. Listed rather than guessed, so a real colour cannot
 * hide behind a loose pattern.
 */
const NOT_A_COLOUR = new Set([
  "xs", "sm", "base", "lg", "xl", "left", "right", "center", "t", "b", "l", "r",
  "x", "y", "color", "gradient-to-t", "gradient-to-b", "gradient-to-r", "gradient-to-l",
  "balance", "pretty", "nowrap", "none", "dashed", "dotted", "solid", "hidden",
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("theme tokens", () => {
  test("every colour class in the UI is defined in index.css", () => {
    const defined = new Set(
      [...CSS.matchAll(/--color-([a-z-]+):/g)].map((m) => m[1] as string),
    );
    const missing = new Map<string, string>();

    for (const file of sourceFiles(SRC)) {
      if (file.includes("__tests__")) continue;
      const source = readFileSync(file, "utf8");
      const classes = source.matchAll(
        /\b(?:bg|text|border|ring|fill|stroke|from|via|to|placeholder|outline|decoration)-([a-z][a-zA-Z-]*)/g,
      );
      for (const m of classes) {
        const name = m[1] as string;
        if (defined.has(name) || BUILT_IN.has(name) || NOT_A_COLOUR.has(name)) continue;
        missing.set(name, file.replace(SRC, ""));
      }
    }

    expect([...missing].map(([name, where]) => `${name} (${where})`)).toEqual([]);
  });
});
