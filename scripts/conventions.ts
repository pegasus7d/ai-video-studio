#!/usr/bin/env bun
/**
 * The two gates in AGENTS.md that are greps rather than lint rules.
 *
 * Note the literal: AGENTS.md calls this the "`not implemented:` grep" with a colon,
 * but the template string it is meant to catch is `throw new Error("not implemented")`
 * with none. Matching the documented literal would match nothing, so this matches the
 * string the templates actually emit.
 */
import { Glob } from "bun";

const BANNED_NAMES = ["utils.ts", "helpers.ts", "types.ts", "misc.ts", "common.ts"];
const SCAFFOLD = /not implemented/i;

const problems: string[] = [];

for await (const file of new Glob("src/**/*.ts").scan(".")) {
  const name = file.split("/").at(-1) ?? "";
  if (BANNED_NAMES.includes(name)) {
    problems.push(
      `${file}: '${name}' is banned — name the file after what it does, and split per ` +
        `docs/07-conventions.md rather than into a junk drawer.`,
    );
  }

  const text = await Bun.file(file).text();
  // The marker only counts in code, not in a comment explaining the gate.
  for (const [i, line] of text.split("\n").entries()) {
    if (SCAFFOLD.test(line) && !line.trimStart().startsWith("*") && !line.trimStart().startsWith("//")) {
      problems.push(`${file}:${i + 1}: unfinished scaffold — a stub cannot be merged.`);
    }
  }
}

if (problems.length > 0) {
  for (const p of problems) process.stderr.write(`  ${p}\n`);
  process.stderr.write(`\n${problems.length} convention violation(s)\n`);
  process.exit(1);
}
process.stdout.write("conventions ok\n");
