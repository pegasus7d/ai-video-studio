import { z } from "zod";
import { allTools, toolNamed } from "@core/tool-registry.ts";
import { budgetOf, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { hostSkill } from "@core/host-skill.ts";
import { createDb } from "@core/db/client.ts";
import { nextSeq, putToolCall } from "@core/tool-log.ts";
import { MANIFEST } from "@core/tool.ts";

/**
 * `avs tool <name> [--json '<args>'] [--budget n]` and `avs tools [--json]`.
 *
 * One adapter for every tool, rather than a hand-written verb each. Ten verbs would
 * be ten places to forget a gate, and a tool added tomorrow would be unreachable
 * until someone wrote its command; this way the barrel is the surface.
 *
 * `avs tools --json` is also what a host agent reads to learn the shapes — the same
 * schemas the tools validate against, so a host cannot be told one thing and checked
 * against another.
 */
/**
 * The CLI's half of a tool call.
 *
 * It records into the SAME table the HTTP route writes, so `avs trace --tools` shows
 * one history whichever way a call arrived. The CLI does not go through the server
 * to get there: a command that needs a server running is a worse debugging tool than
 * one that does not, and the point of a trace is to be readable when things are broken.
 */
const cliContext = (flags: Record<string, string>): ToolContext => {
  const turnId = flags["turn"] ?? `turn_${Date.now().toString(36)}`;
  const db = createDb(MANIFEST);
  let seq = nextSeq(db, turnId);
  return {
    caller: flags["caller"] ?? "cli",
    // The CLI is a person at a keyboard: they are the thing stopping a runaway loop.
    busy: () => false,
    budget: budgetOf(Number(flags["budget"] ?? 1)),
    turnId,
    onCall: (call) => { putToolCall(db, { ...call, turnId, seq }); seq += 1; },
  };
};

export async function toolsCommand(flags: Record<string, string>): Promise<number> {
  const tools = allTools();
  if (flags["json"] !== undefined) {
    const payload = tools.map((t) => ({
      name: t.meta.name,
      summary: t.meta.summary,
      mutates: t.meta.mutates,
      costs: t.meta.costs,
      local: t.meta.local,
      input: z.toJSONSchema(t.input),
    }));
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return 0;
  }
  const width = Math.max(...tools.map((t) => t.meta.name.length));
  for (const t of tools) {
    const cost = t.meta.costs === "minutes" ? "minutes" : "      ";
    process.stdout.write(`  ${t.meta.name.padEnd(width)}  ${cost}  ${t.meta.summary}\n`);
  }
  return 0;
}

export async function toolCommand(
  name: string | undefined,
  flags: Record<string, string>,
): Promise<number> {
  if (name === undefined) {
    process.stderr.write("usage: avs tool <name> [--json '<args>']\n");
    return 2;
  }
  const tool = toolNamed(name);
  if (tool === undefined) {
    const known = allTools().map((t) => t.meta.name).join(", ");
    process.stderr.write(`no tool named ${name}. Registered: ${known}\n`);
    return 2;
  }

  let args: unknown = {};
  const raw = flags["json"];
  if (raw !== undefined && raw !== "true") {
    try {
      args = JSON.parse(raw);
    } catch {
      process.stderr.write(`--json was not valid JSON: ${raw}\n`);
      return 2;
    }
  }

  const res = await runTool(tool, args as never, cliContext(flags));
  if (!res.ok) {
    process.stderr.write(`${res.code}: ${res.detail}\n`);
    return 1;
  }
  process.stdout.write(`${JSON.stringify(res.value, null, 2)}\n`);
  return 0;
}

/**
 * `avs skill <id>` — a director pack as a host agent reads it.
 *
 * The same bytes a local director gets for the craft rules, plus how to call. Piping
 * it into `.claude/skills/` is how a host is briefed; printing it is how a person
 * checks what the host was told.
 */
export function skillCommand(id: string | undefined): number {
  if (id === undefined) {
    process.stderr.write("usage: avs skill <agent-id>\n");
    return 2;
  }
  try {
    process.stdout.write(hostSkill(id));
    return 0;
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }
}
