import { loadPack } from "@core/agent-pack.ts";
import { allTools } from "@core/tool-registry.ts";

/**
 * A director pack, rendered as a skill file for a host agent.
 *
 * HyperFrames' `SKILL.md` and OpenMotion's director skill are both exactly this: a
 * numbered contract and a work loop, written for a general model that holds its own
 * loop and calls a CLI. We generate ours from the same pack the local director reads,
 * so the two callers cannot quietly be given different instructions and then compared
 * — which is how this project's first agent experiment produced a confident wrong
 * number three times running.
 *
 * The tool table is generated from the registry rather than written here, so a tool
 * added tomorrow appears in the host's instructions without anyone remembering to
 * mention it.
 */
export function hostSkill(id: string): string {
  const pack = loadPack("agents", id);
  if (pack.host === undefined) {
    throw new Error(`agent pack ${id}: no "# Host" half, so there is nothing to give a host`);
  }

  const width = Math.max(...allTools().map((t) => t.meta.name.length));
  const table = allTools()
    .map((t) => `  ${t.meta.name.padEnd(width)}  ${t.meta.costs.padEnd(7)}  ${t.meta.summary}`)
    .join("\n");

  return [
    "---",
    `name: avs-${pack.id}`,
    `description: ${pack.description}`,
    "---",
    "",
    `# ${pack.id}`,
    "",
    pack.template.system.trim(),
    "",
    "## The tools",
    "",
    "```",
    table,
    "```",
    "",
    "## Calling them",
    "",
    pack.host.trim(),
    "",
  ].join("\n");
}
