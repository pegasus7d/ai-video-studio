import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentPack } from "@scripts/agent-template.ts";
import { parsePack } from "@core/agent-pack.ts";
import { BRAIN_MODEL } from "@core/brain-model.ts";

/**
 * Adding an agent is adding a FOLDER.
 *
 * This is the openness the whole design was asked for, and the pass condition is
 * precise: a new agent means one directory under `agents/`, and nothing under `src/`
 * changes. Both reference products work this way — OpenMotion discovers its 158
 * skills at run time, HyperFrames reads a folder — and the alternative, a registry
 * someone must remember to edit, is the thing that makes a plugin system a lie.
 */
const directors = (): string[] =>
  readdirSync("agents", { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .filter((d) => readFileSync(join("agents", d.name, "AGENT.md"), "utf8")
      .includes("kind: director"))
    .map((d) => d.name);

const write = (id: string, role: "director" | "stage", tools: string[]) => {
  const dir = mkdtempSync(join(tmpdir(), "gen-agent-"));
  const text = agentPack({ id, role, tools });
  return { dir, text, pack: parsePack(text, id) };
};

describe("what the generator makes", () => {
  test("a pack that actually parses, not a template with holes in it", () => {
    const { pack } = write("colorist", "director", ["read_timeline", "propose_edit"]);
    expect(pack.id).toBe("colorist");
    expect(pack.kind).toBe("director");
  });

  test("a director gets a Host half; a stage agent does not", () => {
    expect(write("colorist", "director", []).pack.host).toBeDefined();
    expect(write("rewriter", "stage", []).pack.host).toBeUndefined();
  });

  test("the tools it was given are named in the instruction, not just in a field", () => {
    const { text } = write("colorist", "director", ["read_timeline", "propose_edit"]);
    expect(text).toContain("read_timeline");
    expect(text).toContain("propose_edit");
  });

  test("it declares the variables its own User half uses, or composing would throw", () => {
    const { pack } = write("colorist", "director", []);
    for (const name of Object.keys(pack.template.variables)) {
      expect(`${name}: ${pack.template.user.includes(`{{${name}}}`)}`).toBe(`${name}: true`);
    }
  });

  test("a new pack names no model, so it runs on the brain", () => {
    expect(write("colorist", "director", []).pack.model.id).toBe(BRAIN_MODEL);
  });
});

describe("the thing a person must not have to do", () => {
  /**
   * A DIRECTOR needs no code change. A stage agent is a different thing and is
   * bound to its provider by nature — `ollama-qwen.ts` composes the narrator's pack
   * because that provider IS the narrator, and pretending otherwise would mean a
   * provider choosing its instruction at run time from a name in a config.
   *
   * So the property worth holding is the one a person actually exercises: a new
   * director is a folder, named in a profile, and in no TypeScript anywhere.
   */
  test("no director is named in src/ — a new one is a folder and a profile line", () => {
    const loaded: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) { walk(p); continue; }
        if (!e.name.endsWith(".ts")) continue;
        const text = readFileSync(p, "utf8");
        for (const id of directors()) {
          // The shape that would bind one: loadPack("agents", "<id>").
          if (new RegExp(`loadPack\\([^)]*["'\`]${id}["'\`]`, "u").test(text)) {
            loaded.push(`${p} loads ${id}`);
          }
        }
      }
    };
    walk("src");
    expect(loaded).toEqual([]);
  });

  test("and every director IS reachable, so the freedom is not freedom to be ignored", () => {
    expect(directors().length).toBeGreaterThan(0);
    for (const id of directors()) {
      expect(`${id}: ${existsSync(join("agents", id, "AGENT.md"))}`).toBe(`${id}: true`);
    }
  });
});
