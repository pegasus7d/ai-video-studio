import { describe, expect, test } from "bun:test";
import { loadPack } from "@core/agent-pack.ts";
import { hostSkill } from "@core/host-skill.ts";
import { allTools } from "@core/tool-registry.ts";

/**
 * A director pack is read by a HOST agent, not by a provider.
 *
 * HyperFrames' `SKILL.md` and OpenMotion's director skill are both this: a numbered
 * contract plus a work loop, written for a general model that holds its own loop and
 * calls a CLI. We render ours from the same pack a local director would use, so the
 * two callers cannot be given different instructions and then compared.
 *
 * The `# Host` half exists because the two differ in exactly one way: a host is told
 * HOW to call (the command line, the JSON), while a local caller is handed a tool
 * name from an enum and never sees a shell.
 */
describe("the pack", () => {
  const pack = loadPack("agents", "director");

  test("declares itself a director, so nothing loads it as a stage agent", () => {
    expect(pack.kind).toBe("director");
  });

  test("the system half carries the craft rules, not this turn's film", () => {
    expect(pack.template.system).toContain("check_film");
    expect(pack.template.system).not.toContain("{{");
  });

  test("every tool it names is a tool that exists", () => {
    const known = new Set(allTools().map((t) => t.meta.name));
    const named = [...pack.template.system.matchAll(/`(\w+)`/gu)]
      .map((m) => m[1] as string)
      .filter((w) => w.endsWith("_film") || w.endsWith("_timeline") || w.endsWith("_edit"));
    expect(named.length).toBeGreaterThan(0);
    for (const n of named) expect(`${n}: ${known.has(n)}`).toBe(`${n}: true`);
  });
});

describe("what a host is handed", () => {
  const skill = hostSkill("director");

  test("it is a skill file, with the front matter a host reads", () => {
    expect(skill.startsWith("---\n")).toBe(true);
    expect(skill).toContain("name: ");
    expect(skill).toContain("description: ");
  });

  test("it tells the host how to call, which the pack's system half never does", () => {
    expect(skill).toContain("avs tool");
  });

  test("the craft rules are the SAME bytes the local director would get", () => {
    const pack = loadPack("agents", "director");
    expect(skill).toContain(pack.template.system.trim());
  });

  test("it lists the tools with what each costs, so a host knows what is expensive", () => {
    expect(skill).toContain("minutes");
    expect(skill).toContain("read_timeline");
  });

  test("it says to stop before rendering rather than render and report", () => {
    expect(skill.toLowerCase()).toContain("stop");
  });
});
