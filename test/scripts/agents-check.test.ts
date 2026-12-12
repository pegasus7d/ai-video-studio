import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkAgents, PACK_BYTES } from "@scripts/agents.ts";

/**
 * The gate for instructions, which are now source code.
 *
 * Every rule here exists because the failure it catches is silent. A pack that
 * does not load fails a render fifteen minutes in; a turn variable in a system
 * instruction makes two runs incomparable and nothing says so; and the very first
 * pack written in this repo would not load at all because an unquoted YAML
 * description containing a comma became a second key — which produced a Zod error
 * about an "unrecognized key" that read like nonsense.
 */
const packDir = (): string => mkdtempSync(join(tmpdir(), "avs-agcheck-"));

const write = (root: string, id: string, body: string): void => {
  mkdirSync(join(root, id), { recursive: true });
  writeFileSync(join(root, id, "AGENT.md"), body);
};

const GOOD = `---
id: good
kind: good
description: A pack that is fine.
model: { id: "qwen2.5:7b-instruct" }
variables:
  language: { scope: run, description: "the language" }
  topic: { scope: turn, description: "this turn's topic" }
---
# System
You write in {{language}}.

# User
{{topic}}
`;

describe("checkAgents", () => {
  test("says nothing about a pack that is fine", () => {
    const root = packDir();
    write(root, "good", GOOD);
    expect(checkAgents(root)).toEqual([]);
  });

  test("catches a turn variable in the system instruction", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("You write in {{language}}.", "You write about {{topic}}."));
    expect(checkAgents(root).join()).toContain("topic");
  });

  test("catches a variable used but never declared", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("{{topic}}\n", "{{topic}} in {{style}}\n"));
    expect(checkAgents(root).join()).toContain("style");
  });

  test("catches a variable declared but never used — it is a promise nothing keeps", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("variables:", "variables:\n  spare: { scope: turn, description: x }"));
    expect(checkAgents(root).join()).toContain("spare");
  });

  test("catches the comma that YAML turns into a second key", () => {
    // The exact failure the first real pack hit. An unquoted flow-mapping value
    // containing a comma silently becomes another key, and the Zod error names
    // the prose rather than the mistake.
    const root = packDir();
    write(root, "good", GOOD.replace('description: "the language" }', "description: the language, spoken }"));
    expect(checkAgents(root).join()).toMatch(/quote|unrecognized/i);
  });

  test("catches a missing half", () => {
    const root = packDir();
    write(root, "good", GOOD.slice(0, GOOD.indexOf("# User")));
    expect(checkAgents(root).join()).toMatch(/user/i);
  });

  test("catches a reference named but not present", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("variables:", "references: [nope.md]\nvariables:"));
    expect(checkAgents(root).join()).toContain("nope.md");
  });

  test("names the pack in every problem, since a run loads several", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("You write in {{language}}.", "You write about {{topic}}."));
    expect(checkAgents(root)[0]).toContain("good");
  });

  test("a folder with no AGENT.md is a problem, not a thing to skip", () => {
    const root = packDir();
    mkdirSync(join(root, "halfbuilt"), { recursive: true });
    expect(checkAgents(root).join()).toContain("halfbuilt");
  });
});

describe("what a pack may promise (plan 07 S5)", () => {
  test("a pack over its byte budget fails, saying by how much", () => {
    // A 7B loses the TOP of an over-long prompt, silently — and the top is the rules.
    const root = packDir();
    write(root, "good", GOOD.replace("You write in {{language}}.", `You write in {{language}}. ${"x".repeat(PACK_BYTES)}`));
    expect(checkAgents(root).join()).toContain("over its budget");
  });

  test("a pack naming a tool that does not exist fails", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("You write in {{language}}.", "You write in {{language}}. Call `find_blocks` first."));
    expect(checkAgents(root).join()).toContain("find_blocks");
  });

  test("a pack naming a block that does not exist fails; one that does is fine", () => {
    const root = packDir();
    write(root, "good", GOOD.replace("You write in {{language}}.", "{{language}}: `blocks/fireworks`, `blocks/quote`, `find_block`, `nothing_new`."));
    expect(checkAgents(root)).toEqual([expect.stringContaining("blocks/fireworks")]);
  });
});

describe("the packs in this repo", () => {
  test("all pass", () => {
    expect(checkAgents("agents")).toEqual([]);
  });
});
