import { describe, expect, test } from "bun:test";
import { toolCommand, toolsCommand } from "@cli/tool-command.ts";

/**
 * One adapter, not one verb per tool.
 *
 * `avs tool <name>` is how a host agent reaches every tool and how a person tries one
 * by hand. Ten hand-written verbs would mean ten places to forget a gate; this way a
 * tool added tomorrow is callable the moment it is in the barrel.
 */
describe("avs tools", () => {
  test("lists every registered tool with what it costs", async () => {
    const real = process.stdout.write.bind(process.stdout);
    let out = "";
    process.stdout.write = ((s: string) => { out += s; return true; }) as typeof process.stdout.write;
    try { await toolsCommand({}); } finally { process.stdout.write = real; }
    expect(out).toContain("check_film");
    expect(out).toContain("read_timeline");
  });

  test("--json gives a host the input schema it must fill in", async () => {
    const real = process.stdout.write.bind(process.stdout);
    let out = "";
    process.stdout.write = ((s: string) => { out += s; return true; }) as typeof process.stdout.write;
    try { await toolsCommand({ json: "true" }); } finally { process.stdout.write = real; }
    const parsed = JSON.parse(out) as Array<{ name: string; input: { properties?: object } }>;
    const check = parsed.find((t) => t.name === "check_film");
    expect(check?.input.properties).toBeDefined();
  });
});

describe("avs tool <name>", () => {
  test("a name nobody registered is refused by name, and exits non-zero", async () => {
    const real = process.stderr.write.bind(process.stderr);
    let err = "";
    process.stderr.write = ((s: string) => { err += s; return true; }) as typeof process.stderr.write;
    let code: number;
    try { code = await toolCommand("no_such_tool", {}); } finally { process.stderr.write = real; }
    expect(code).not.toBe(0);
    expect(err).toContain("no_such_tool");
  });

  test("bad JSON in --json is a refusal, not a stack", async () => {
    const real = process.stderr.write.bind(process.stderr);
    let err = "";
    process.stderr.write = ((s: string) => { err += s; return true; }) as typeof process.stderr.write;
    let code: number;
    try { code = await toolCommand("check_film", { json: "{not json" }); } finally { process.stderr.write = real; }
    expect(code).not.toBe(0);
    expect(err.toLowerCase()).toContain("json");
  });

  test("an argument the tool does not know is refused, naming it", async () => {
    const real = process.stderr.write.bind(process.stderr);
    let err = "";
    process.stderr.write = ((s: string) => { err += s; return true; }) as typeof process.stderr.write;
    let code: number;
    try {
      code = await toolCommand("check_film", { json: '{"runn":"x"}' });
    } finally { process.stderr.write = real; }
    expect(code).not.toBe(0);
    expect(err).toContain("runn");
  });
});
