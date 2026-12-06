#!/usr/bin/env bun
/**
 * Generates the provider inventory in docs/02-providers.md (AGENTS.md: the generators
 * emit the doc entry too).
 *
 * A hand-maintained table of what exists rots the moment someone adds a provider and
 * forgets the doc — the same silent-absence failure ADR 0003 gives as the reason the
 * registry is generated. `--check` makes a stale table a CI failure.
 *
 *   bun run gen:docs           rewrite the table
 *   bun run gen:docs --check   fail if it is stale
 */
import { allStages, providersFor } from "@core/registry.ts";
import type { StageKind } from "@core/stage-kinds.ts";

const TARGET = "docs/02-providers.md";
const BEGIN = "<!-- BEGIN GENERATED: bun run gen:docs -->";
const END = "<!-- END GENERATED -->";

function table(): string {
  const rows: string[] = [
    "| Stage | Provider | Backend | RAM | Heavy | Quality | Version |",
    "|---|---|---|---|---|---|---|",
  ];
  let count = 0;
  for (const stage of allStages()) {
    const providers = [...providersFor(stage.kind as StageKind)]
      .sort((a, b) => a.meta.id.localeCompare(b.meta.id));
    for (const p of providers) {
      count++;
      rows.push(
        `| \`${stage.kind}\` | \`${p.meta.id}\` | ${p.meta.backend} | ` +
          `${p.meta.ramGB === 0 ? "—" : `${p.meta.ramGB} GB`} | ` +
          `${p.meta.heavy ? "**yes**" : "no"} | ${p.meta.quality} | ${p.meta.version} |`,
      );
    }
    if (providers.length === 0) {
      rows.push(`| \`${stage.kind}\` | *(pure stage — no provider)* | — | — | — | — | — |`);
    }
  }
  rows.push("", `${count} providers across ${allStages().length} stages.`);
  rows.push("", "RAM is measured, not estimated — see `07-conventions.md`. `heavy` means at");
  rows.push("most one resident at a time, which the Governor enforces.");
  return rows.join("\n");
}

async function main(): Promise<number> {
  const current = await Bun.file(TARGET).text();
  const begin = current.indexOf(BEGIN);
  const end = current.indexOf(END);
  if (begin === -1 || end === -1) {
    process.stderr.write(`${TARGET} is missing its GENERATED markers\n`);
    return 1;
  }

  const next =
    `${current.slice(0, begin + BEGIN.length)}\n\n${table()}\n\n${current.slice(end)}`;

  if (process.argv.includes("--check")) {
    if (next === current) {
      process.stdout.write("provider docs up to date\n");
      return 0;
    }
    process.stderr.write(
      `${TARGET} is stale — run \`bun run gen:docs\`.\n` +
        "A provider missing from the docs is as invisible as one missing from the barrel.\n",
    );
    return 1;
  }

  await Bun.write(TARGET, next);
  process.stdout.write(`${TARGET}: provider table regenerated\n`);
  return 0;
}

process.exit(await main());
