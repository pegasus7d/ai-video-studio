#!/usr/bin/env bun
/**
 * Writes the pipeline diagram into docs/01-architecture.md.
 *
 * Same mechanism as `gen:docs`: BEGIN/END markers, `--check` makes a stale picture a
 * gate failure. Prose outside the markers is hand-written and allowed to argue; the
 * picture inside is not allowed to be hand-edited, because a hand-edited diagram is
 * one nobody will re-derive and therefore one that will quietly stop being true.
 *
 *   bun run gen:diagram           rewrite the diagram
 *   bun run gen:diagram --check   fail if it is stale
 */
import { pipelineDiagram } from "@scripts/diagram.ts";

const TARGET = "docs/01-architecture.md";
const BEGIN = "<!-- BEGIN GENERATED: bun run gen:diagram -->";
const END = "<!-- END GENERATED -->";

async function main(): Promise<number> {
  const current = await Bun.file(TARGET).text();
  const begin = current.indexOf(BEGIN);
  const end = current.indexOf(END);
  if (begin === -1 || end === -1) {
    process.stderr.write(`${TARGET} is missing its GENERATED markers\n`);
    return 1;
  }

  const body = ["```mermaid", pipelineDiagram(), "```"].join("\n");
  const next = `${current.slice(0, begin + BEGIN.length)}\n\n${body}\n\n${current.slice(end)}`;

  if (process.argv.includes("--check")) {
    if (next === current) {
      process.stdout.write("pipeline diagram up to date\n");
      return 0;
    }
    process.stderr.write(
      `${TARGET} diagram is stale — run \`bun run gen:diagram\`.\n` +
        "A stage missing from the picture is as invisible as one missing from the barrel.\n",
    );
    return 1;
  }

  await Bun.write(TARGET, next);
  process.stdout.write(`${TARGET}: pipeline diagram regenerated\n`);
  return 0;
}

process.exit(await main());
