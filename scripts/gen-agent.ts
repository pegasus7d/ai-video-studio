import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { parsePack } from "@core/agent-pack.ts";
import { agentPack, type AgentSpec } from "@scripts/agent-template.ts";

/**
 * `bun run gen:agent --id <name> --role director|stage [--tools a,b]`
 *
 * Writes `agents/<id>/AGENT.md` and nothing else. The proof that this project is
 * open is that `git status` after running it shows one new directory and no change
 * under `src/`.
 */
const flag = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const id = flag("id");
const role = (flag("role") ?? "director") as AgentSpec["role"];

if (id === undefined || !/^[a-z][a-z0-9-]*$/u.test(id)) {
  process.stderr.write("usage: bun run gen:agent --id <lower-kebab> [--role director|stage] [--tools a,b]\n");
  process.exit(2);
}
if (role !== "director" && role !== "stage") {
  process.stderr.write(`--role must be director or stage, not ${role}\n`);
  process.exit(2);
}

const dir = join("agents", id);
if (existsSync(dir)) {
  process.stderr.write(`agents/${id} already exists. The folder name IS the id.\n`);
  process.exit(2);
}

const tools = (flag("tools") ?? "").split(",").map((t) => t.trim()).filter((t) => t !== "");
const text = agentPack({ id, role, tools });

// Parsed before it is written: a generator whose output does not load is a generator
// whose first act is to be debugged.
parsePack(text, id);

mkdirSync(dir, { recursive: true });
await Bun.write(join(dir, "AGENT.md"), text);
process.stdout.write(
  `${join(dir, "AGENT.md")}\n` +
  `Nothing under src/ changed. Edit the TODOs, then \`bun run agents:check\`.\n`,
);
