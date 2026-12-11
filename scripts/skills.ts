import { readdirSync } from "node:fs";
import { join } from "node:path";
import { loadPack } from "@core/agent-pack.ts";

/**
 * Which packs a host agent is briefed on, and where that briefing lives.
 *
 * Only a director. A stage agent is called by a provider with a composed prompt and
 * no host ever reads it; generating a skill for one would put instructions in front
 * of a model that cannot act on them.
 */
export const SKILLS_ROOT = ".claude/skills";

export const skillPath = (id: string): string =>
  join(SKILLS_ROOT, `avs-${id}`, "SKILL.md");

export function directorIds(): string[] {
  return readdirSync("agents", { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .filter((id) => {
      try {
        return loadPack("agents", id).kind === "director";
      } catch {
        return false;
      }
    })
    .sort();
}
