import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { hostSkill } from "@core/host-skill.ts";
import { directorIds, skillPath } from "@scripts/skills.ts";

/**
 * Write each director pack as a host skill, and fail the build when one is stale.
 *
 * A skill file is a COPY — the pack's craft rules plus the tool table. Copies rot:
 * add a tool and the host is still told about five, proposes something it cannot do,
 * and reads a refusal nobody can explain. The gate is what makes "both callers were
 * given the same rules" a fact instead of an intention, which matters because the
 * whole point of having two is to compare them.
 */
async function main(): Promise<number> {
  const check = process.argv.includes("--check");
  let stale = 0;

  for (const id of directorIds()) {
    const path = skillPath(id);
    const content = hostSkill(id);
    const current = await Bun.file(path).text().catch(() => "");
    if (current === content) continue;
    if (check) {
      process.stderr.write(
        `${path} is stale — run \`bun run gen:skills\`.\n` +
          "A host briefed from an old copy proposes tools that no longer exist.\n",
      );
      stale += 1;
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    await Bun.write(path, content);
    process.stdout.write(`${path}\n`);
  }

  if (check && stale === 0) process.stdout.write("host skills up to date\n");
  return stale === 0 ? 0 : 1;
}

process.exit(await main());
