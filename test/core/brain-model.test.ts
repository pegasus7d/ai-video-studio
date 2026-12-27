import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { loadPack } from "@core/agent-pack.ts";
import { BRAIN_MODEL } from "@core/brain-model.ts";
import ambient from "@providers/motion/ollama-qwen-ambient.ts";
import beats from "@providers/beats/ollama-qwen-beats.ts";
import h3Shots from "@providers/beats/ollama-h3-shots.ts";
import script from "@providers/script/ollama-qwen.ts";

/** The owner's rule (2026-12-27): one brain, named in one file. The old one is deleted from the machine. */
const read = (path: string): string => readFileSync(path, "utf8");
const under = (pattern: string): string[] => [...new Bun.Glob(pattern).scanSync(".")];

describe("the brain has one name, in one place", () => {
  test("no source, pack, profile or script names it, or the model it replaced", () => {
    const files = ["src/**/*.ts", "scripts/**/*.ts", "agents/*/AGENT.md", "profiles/*.yaml", "start.sh"].flatMap(under);
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => /qwen2\.5:|qwen3\.5-35b/u.test(read(f)))).toEqual(["src/core/brain-model.ts"]);
  });

  test("Colab serves it under the same name: the VM cannot read our source", () => {
    expect(read("scripts/colab/brain.sh")).toContain(`\nMODEL=${BRAIN_MODEL}\n`);
    expect(read("scripts/colab/remote.py")).toContain(`BRAIN_NAME = "${BRAIN_MODEL}:latest"`);
  });

  test("every text provider runs on it, and says it holds it", () => {
    for (const p of [script, beats, h3Shots, ambient]) {
      const params = p.params.parse({}) as never;
      expect((params as { model: string }).model).toBe(BRAIN_MODEL);
      expect(p.holds?.(params)).toBe(BRAIN_MODEL);
      expect(p.meta.ramGB).toBe(11);
    }
  });

  test("a pack that names no model runs on the brain; one that needs eyes names its own", () => {
    for (const id of ["ambient", "cutter", "director", "editor", "locator", "mood", "narrator", "shot-designer", "shot-writer"]) {
      expect(loadPack("agents", id).model.id).toBe(BRAIN_MODEL);
    }
    expect(loadPack("agents", "picture-judge").model.id).not.toBe(BRAIN_MODEL);
  });
});
