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

/**
 * A system instruction written into code.
 *
 * Instructions are data now (`agents/`, ADR 0016) because the same model on one
 * corpus scored 30%, 15% and 85% across three wordings — behaviour that swings
 * that far on an edit must be reviewable, diffable and hashed into `artifactId`.
 * A literal in `src/` is none of those, and the next one will be written by
 * someone in a hurry rather than by someone who disagrees.
 */
const SYSTEM_PROMPT = /["'`](You are|You write|You turn|You convert|You help)\b/;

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

  for (const [i, line] of text.split("\n").entries()) {
    if (!SYSTEM_PROMPT.test(line)) continue;
    if (line.trimStart().startsWith("*") || line.trimStart().startsWith("//")) continue;
    problems.push(
      `${file}:${i + 1}: a system instruction in code. Put it in agents/<id>/AGENT.md ` +
        "and compose it — an instruction in a string literal is not reviewable, not " +
        "diffable, and invisible to artifactId.",
    );
  }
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
