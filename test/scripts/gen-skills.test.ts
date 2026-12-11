import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { directorIds, skillPath } from "@scripts/skills.ts";
import { hostSkill } from "@core/host-skill.ts";

/**
 * The host's instructions are generated, and a stale copy fails the build.
 *
 * A skill file is a COPY of the pack plus the tool table. Copies rot: add a tool and
 * the host is still told about five, propose an op it cannot make, and read a refusal
 * nobody can explain. The gate is what makes "the host and the local director were
 * given the same rules" a fact rather than an intention.
 */
describe("which packs get one", () => {
  test("a director does", () => {
    expect(directorIds()).toContain("director");
  });

  test("a stage agent does not — a provider calls it, no host ever reads it", () => {
    expect(directorIds()).not.toContain("narrator");
    expect(directorIds()).not.toContain("shot-designer");
  });
});

describe("the file on disk", () => {
  test("it exists where a host looks for it", () => {
    expect(existsSync(skillPath("director"))).toBe(true);
  });

  test("it is byte-identical to what the pack renders right now", () => {
    expect(readFileSync(skillPath("director"), "utf8")).toBe(hostSkill("director"));
  });

  test("it names every tool, so adding one cannot leave the host unaware", () => {
    const text = readFileSync(skillPath("director"), "utf8");
    for (const name of ["check_film", "read_timeline", "propose_edit", "render",
      "redo_stage", "probe_video", "generate"]) {
      expect(`${name}: ${text.includes(name)}`).toBe(`${name}: true`);
    }
  });
});
