import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPack, parsePack } from "@core/agent-pack.ts";

/**
 * An agent's instruction is its source code, so it lives in a file a person can
 * read, review and diff — not in a TypeScript string literal where a one-word
 * change looks like a code change and nothing measures it.
 *
 * The format is the one both reference repos converged on: YAML front matter
 * saying what this is and what it needs, then the prose.
 */
const PACK = `---
id: narrator
kind: narrator
description: Writes narration a person can speak aloud.
model: { id: "qwen2.5:7b-instruct", temperature: 0.2 }
variables:
  language: { scope: run, description: ISO 639-1 of the video }
  topic: { scope: turn, description: what the person asked for }
---
# System
You write narration for documentary videos, in {{language}}.

# User
Topic: {{topic}}
`;

describe("parsePack", () => {
  test("reads who it is and what it needs", () => {
    const p = parsePack(PACK, "narrator");
    expect(p.id).toBe("narrator");
    expect(p.kind).toBe("narrator");
    expect(p.model.id).toBe("qwen2.5:7b-instruct");
    expect(p.template.variables["language"]?.scope).toBe("run");
  });

  test("splits the two halves at their headings", () => {
    const p = parsePack(PACK, "narrator");
    expect(p.template.system).toBe("You write narration for documentary videos, in {{language}}.");
    expect(p.template.user).toBe("Topic: {{topic}}");
  });

  test("a pack with no # User half is refused — a prompt is two things", () => {
    const broken = PACK.slice(0, PACK.indexOf("# User"));
    expect(() => parsePack(broken, "narrator")).toThrow(/user/i);
  });

  test("a pack with no # System half is refused too", () => {
    expect(() => parsePack(`---\nid: a\nkind: a\ndescription: d\nmodel: { id: m }\nvariables: {}\n---\n# User\nx\n`, "a"))
      .toThrow(/system/i);
  });

  test("the folder name must match the id, or two packs could claim one name", () => {
    expect(() => parsePack(PACK, "somebody-else")).toThrow(/narrator/);
  });

  test("the hash covers the whole file, so any edit to it is visible downstream", () => {
    const a = parsePack(PACK, "narrator");
    const b = parsePack(PACK.replace("documentary videos", "documentary films"), "narrator");
    expect(a.hash).not.toBe(b.hash);
  });
});

describe("loadPack", () => {
  const root = (): string => mkdtempSync(join(tmpdir(), "avs-pack-"));

  test("reads a folder and appends its references under their own headings", () => {
    // References keep the instruction readable: the character in AGENT.md, the
    // long detail in a file beside it, concatenated at compose time so the model
    // sees one document.
    const dir = root();
    mkdirSync(join(dir, "narrator", "references"), { recursive: true });
    writeFileSync(join(dir, "narrator", "AGENT.md"),
      PACK.replace("variables:", "references: [voice.md]\nvariables:"));
    writeFileSync(join(dir, "narrator", "references", "voice.md"), "Plain declarative sentences.");

    const p = loadPack(dir, "narrator");
    expect(p.template.system).toContain("You write narration");
    expect(p.template.system).toContain("## voice");
    expect(p.template.system).toContain("Plain declarative sentences.");
  });

  test("a reference the pack names but does not have is an error, not a silent gap", () => {
    const dir = root();
    mkdirSync(join(dir, "narrator"), { recursive: true });
    writeFileSync(join(dir, "narrator", "AGENT.md"),
      PACK.replace("variables:", "references: [missing.md]\nvariables:"));
    expect(() => loadPack(dir, "narrator")).toThrow("missing.md");
  });

  test("the hash changes when a reference changes, not only when AGENT.md does", () => {
    // Otherwise editing the voice file would reuse artifacts written under the old
    // voice — the exact bug this repo already shipped once with meta.version.
    const dir = root();
    mkdirSync(join(dir, "narrator", "references"), { recursive: true });
    const agent = PACK.replace("variables:", "references: [voice.md]\nvariables:");
    writeFileSync(join(dir, "narrator", "AGENT.md"), agent);
    writeFileSync(join(dir, "narrator", "references", "voice.md"), "Plain sentences.");
    const before = loadPack(dir, "narrator").hash;
    writeFileSync(join(dir, "narrator", "references", "voice.md"), "Vivid sentences.");
    expect(loadPack(dir, "narrator").hash).not.toBe(before);
  });
});

/**
 * Scoped references (plan 07 §4.5, [OM §C.2]): the loop loads only what a turn's
 * scope needs, from a table in the front matter — data the loop applies, not advice
 * the model follows. A 7B loses the top of a prompt past its window.
 */
describe("scoped references", () => {
  const scoped = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "avs-pack-"));
    mkdirSync(join(dir, "narrator", "references"), { recursive: true });
    writeFileSync(join(dir, "narrator", "AGENT.md"), PACK.replace("variables:",
      "references: [voice.md]\nscopes: { fix: [check.md], render: [render.md] }\nvariables:"));
    for (const [f, t] of [["voice.md", "VOICE"], ["check.md", "CHECK"], ["render.md", "RENDER"]]) {
      writeFileSync(join(dir, "narrator", "references", f as string), t as string);
    }
    return dir;
  };

  test("a scope adds its own references and no other scope's", () => {
    const sys = loadPack(scoped(), "narrator", "fix").template.system;
    expect(sys).toContain("VOICE");
    expect(sys).toContain("CHECK");
    expect(sys).not.toContain("RENDER");
  });

  test("no scope loads only the always-on references", () => {
    const sys = loadPack(scoped(), "narrator").template.system;
    expect(sys).toContain("VOICE");
    expect(sys).not.toContain("CHECK");
  });

  test("an unknown scope is an error, not a quietly smaller prompt", () => {
    expect(() => loadPack(scoped(), "narrator", "nope")).toThrow("nope");
  });
});
