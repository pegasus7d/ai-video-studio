import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadRecipe, recipeIds } from "@core/config/load.ts";
import { createDb } from "@core/db/client.ts";
import { runById } from "@core/manifest.ts";
import { nodeTrace } from "@core/node-trace.ts";
import { applyOps, checkNodes, RecipeOp } from "@core/recipe.ts";
import { graphOf } from "@core/recipe-graph.ts";
import { describeOp, writeRecipe } from "@core/thread-recipe.ts";
import { MANIFEST } from "@core/tool.ts";
import { diagnosisOf } from "@shared/diagnose.ts";
import { estimateOf } from "@shared/estimate.ts";
import { parseFlags } from "@cli/flags.ts";

/**
 * The workflow from the command line (ADR 0045; owner, 2026-12-27), for an agent to debug with:
 * `avs recipe list|show|check|edit|estimate|run` and `avs graph --run <id>`. No second path:
 * the ops, the checks, the estimate and the reason for a failure are the chat's and the hand's.
 */
export interface Said { readonly code: number; readonly out: string }
interface Where { readonly recipesDir?: string; readonly dbPath?: string; readonly runsDir?: string; readonly run?: (argv: string[]) => Promise<number> }

const USAGE = `usage:
  avs recipe list
  avs recipe show <id> [--json]
  avs recipe check <id>
  avs recipe edit <id> [--as <name>] <op> ...   ops: set <tool> <key>=<value> | tool <node> <a,b> | off <node> | on <node> | wire <from> <to> | unwire <from> <to>
  avs recipe estimate <id> [--minutes <n>]
  avs recipe run <id> <fixture-dir> [flags of avs run]
  avs graph --run <runId> [--json]
`;
const pad = (s: string, n: number): string => s.padEnd(n);
const typed = (v: string): string | number | boolean => (v === "true" || v === "false" ? v === "true" : v !== "" && Number.isFinite(Number(v)) ? Number(v) : v);

/** One op from its words: `set sdcpp/minimax-h3 takes=1`, `tool tts mlx/kokoro,mock/tts`, `off music`, `wire music compose`. */
export function parseOp(words: ReadonlyArray<string>): RecipeOp | undefined {
  const [op, a, b] = words;
  const eq = b?.indexOf("=") ?? -1;
  const raw = op === "set" && eq > 0 ? { op, provider: a, key: b!.slice(0, eq), value: typed(b!.slice(eq + 1)) }
    : op === "tool" ? { op, node: a, tools: b?.split(",") }
    : op === "off" || op === "on" ? { op, node: a }
    : op === "wire" || op === "unwire" ? { op, from: a, to: b } : undefined;
  const parsed = RecipeOp.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export async function recipeCommand(args: ReadonlyArray<string>, w: Where = {}): Promise<Said> {
  const [verb, id, ...rest] = args;
  const dir = w.recipesDir ?? "recipes";
  if (verb === "list") return { code: 0, out: `${recipeIds(dir).join("\n")}\n` };
  if (verb === undefined || id === undefined) return { code: 2, out: USAGE };
  const recipe = await loadRecipe(id, dir).catch(() => undefined);
  if (recipe === undefined) return { code: 2, out: `no recipe or profile called "${id}"; \`avs recipe list\` names them\n` };
  const flags = parseFlags(rest);

  if (verb === "show") {
    const graph = graphOf(recipe);
    if (flags["json"] !== undefined) return { code: 0, out: `${JSON.stringify(graph, null, 2)}\n` };
    const lines = graph.nodes.map((n) => {
      const settings = n.settings.flatMap((s) => Object.entries(s.values).map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : String(v)}`)).join(" ");
      const from = graph.wires.filter((x) => x.to === n.id).map((x) => x.from).join(", ");
      return `${pad(n.id, 11)} ${pad(n.on ? "on" : "off", 4)} ${pad(n.pure ? "(the studio)" : n.tools.join(" > "), 34)} ${settings}${from === "" ? "" : `  <- ${from}`}`.trimEnd();
    });
    return { code: 0, out: `recipe ${graph.id}\n${lines.join("\n")}\n` };
  }

  if (verb === "check") {
    const nodes = checkNodes(recipe);
    const lines = nodes.flatMap((n) => (n.problems.length === 0 ? [`${pad(n.node, 11)} ok`] : n.problems.map((p) => `${pad(n.node, 11)} PROBLEM  ${p}`)));
    const bad = nodes.filter((n) => n.problems.length > 0).length;
    return { code: bad === 0 ? 0 : 1, out: `${lines.join("\n")}\n${bad === 0 ? "ready to run" : `${bad} node(s) with problems`}\n` };
  }

  if (verb === "estimate") {
    const minutes = Number(flags["minutes"] ?? 1);
    return { code: 0, out: `${id}, ${minutes} min of film: ${estimateOf(recipe, minutes).says}\n` };
  }

  if (verb === "run") {
    const [fixture, ...more] = rest;
    if (fixture === undefined || fixture.startsWith("--") || w.run === undefined) return { code: 2, out: USAGE };
    return { code: await w.run(["run", fixture, "--profile", id, ...more]), out: "" };
  }

  if (verb === "edit") {
    const words = rest.filter((x, i) => x !== "--as" && rest[i - 1] !== "--as");
    // Each quoted argument is an op; unquoted, the words are one op.
    const ops = (words.some((x) => x.includes(" ")) ? words.map((x) => x.split(/\s+/u)) : [words]).map(parseOp);
    if (ops.length === 0 || ops.some((o) => o === undefined)) return { code: 2, out: `not a recipe op\n${USAGE}` };
    const as = flags["as"] ?? id;
    // `profiles/` is written by hand: the app's copy goes to `recipes/`, under a name of its own.
    if (existsSync(join("profiles", `${as}.yaml`))) return { code: 2, out: `${as} is a profile, which the app does not write: add --as <name> to save the change as a recipe\n` };
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/u.test(as)) return { code: 2, out: "a recipe's name is lower-case letters, digits and dashes\n" };
    const folded = applyOps(recipe, ops as RecipeOp[]);
    if (!folded.ok) return { code: 1, out: `refused: ${folded.message}\n` };
    writeRecipe(join(dir, `${as}.yaml`), as, folded.recipe);
    return { code: 0, out: `${(ops as RecipeOp[]).map(describeOp).join("\n")}\nsaved ${join(dir, `${as}.yaml`)}\n` };
  }
  return { code: 2, out: USAGE };
}

/** `avs graph --run <id>`: each node's status, time, units and outputs, and why the run failed: what the chat reads to explain it. */
export async function graphCommand(args: ReadonlyArray<string>, w: Where = {}): Promise<Said> {
  const flags = parseFlags(args);
  const runId = flags["run"];
  const db = createDb(w.dbPath ?? MANIFEST);
  const run = runId === undefined ? undefined : runById(db, runId);
  if (runId === undefined || run === undefined) return { code: 2, out: runId === undefined ? USAGE : `no run ${runId}\n` };
  const recipe = await loadRecipe(run.profileId, w.recipesDir).catch(() => undefined);
  const failed = await diagnosisOf(db, runId, w).catch(() => undefined);
  const nodes = (recipe === undefined ? [] : graphOf(recipe).nodes).map((n) => {
    const t = nodeTrace(db, runId, n.id, w.runsDir);
    const s = t.summary;
    const status = !n.on ? "off" : failed?.node === n.id || t.errors.length > 0 ? "failed" : s === undefined ? "not reached" : "done";
    return {
      node: n.id, status, tool: s?.providerId ?? n.tools[0] ?? "", seconds: (s?.durationMs ?? 0) / 1000,
      units: s === undefined ? undefined : { planned: s.planned, made: s.produced, reused: s.reused, failed: s.failed },
      outputs: t.units.flatMap((u) => u.paths), errors: t.errors,
    };
  });
  const code = failed === undefined ? 0 : 1;
  if (flags["json"] !== undefined) return { code, out: `${JSON.stringify({ run: runId, recipe: run.profileId, nodes, ...(failed === undefined ? {} : { failed }) }, null, 2)}\n` };
  const lines = nodes.map((n) => `${pad(n.node, 11)} ${pad(n.status, 12)} ${n.units === undefined ? "" : `${pad(`${n.seconds.toFixed(1)}s`, 8)} ${n.units.made + n.units.reused}/${n.units.planned} units${n.units.reused > 0 ? ` (${n.units.reused} reused)` : ""}  ${n.tool}  ${n.outputs.length} file(s)`}`.trimEnd());
  const why = failed === undefined ? [] : [
    "", `failed at ${failed.node}: ${failed.says}`,
    ...(failed.fix === undefined ? [] : failed.fix.ops.map((op) => `fix: avs recipe edit ${run.profileId} --as <name> ${opWords(op)}`)),
    ...failed.errors.map((e) => `  ${e}`), `more: avs timeline --run ${runId} --failed`,
  ];
  return { code, out: `run ${runId}  recipe ${run.profileId}\n${[...lines, ...why].join("\n")}\n` };
}

/** `avs recipe ...` and `avs graph ...`, printed; undefined for any other command. */
export async function workflowCommand(command: string | undefined, tail: string[], run: (argv: string[]) => Promise<number>): Promise<number | undefined> {
  if (command !== "recipe" && command !== "graph") return undefined;
  const said = command === "graph" ? await graphCommand(tail) : await recipeCommand(tail, { run });
  process.stdout.write(said.out);
  return said.code;
}

const opWords = (op: RecipeOp): string => {
  switch (op.op) {
    case "set": return `set ${op.provider} ${op.key}=${String(op.value)}`;
    case "tool": return `tool ${op.node} ${op.tools.join(",")}`;
    case "off": case "on": return `${op.op} ${op.node}`;
    case "wire": case "unwire": return `${op.op} ${op.from} ${op.to}`;
  }
};
