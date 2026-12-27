import { loadRecipe } from "@core/config/load.ts";
import type { Db } from "@core/db/client.ts";
import { runById } from "@core/manifest.ts";
import { failedNode, nodeTrace } from "@core/node-trace.ts";
import type { RecipeOp } from "@core/recipe.ts";
import { graphOf } from "@core/recipe-graph.ts";

/**
 * What went wrong with a node, in one plain line, and the recipe change that would fix it
 * when there is one (ADR 0045, owner 2026-12-27: logs are for the chat to read, not the owner).
 *
 * ponytail: a table of the failures this studio has actually had, no model: a render holds the
 * memory a model would need. An error it does not know is said as its own first line. When the
 * director is given `read_node_log`, its reading replaces the last rule.
 */
export interface Diagnosis {
  readonly says: string;
  readonly fix?: { readonly says: string; readonly ops: RecipeOp[] };
}

interface Failed {
  readonly node: string;
  /** The chain in use, and every tool the node takes. */
  readonly tools: ReadonlyArray<string>;
  readonly offered: ReadonlyArray<string>;
  readonly errors: ReadonlyArray<string>;
}

const NOT_SET_UP = /is not there|not installed|not found|ECONNREFUSED|not running|unavailable|no such file|no ComfyUI/iu;

export function diagnose(f: Failed): Diagnosis {
  const raw = f.errors[0] ?? "";
  // "unit-0001: message\n  at stack" -> "message"
  const line = (raw.split("\n")[0] ?? "").replace(/^[\w-]+:\s+/u, "").trim();
  const other = f.offered.find((t) => !f.tools.includes(t) && !t.startsWith("mock/"));
  const swap = (says: string): Diagnosis["fix"] =>
    other === undefined ? undefined : { says, ops: [{ op: "tool", node: f.node, tools: [other] }] };
  const withFix = (says: string, fix: Diagnosis["fix"]): Diagnosis => (fix === undefined ? { says } : { says, fix });

  if (/fixture script\.txt unreadable/u.test(raw)) {
    return withFix(`The ${f.node} node reads a script from a file, and this film has none.`, swap(`Let ${other ?? ""} write the script`));
  }
  if (/no GPU/iu.test(raw)) return { says: `No GPU was free for the ${f.node} node. Nothing is wrong with the recipe; try again in a while.` };
  if (NOT_SET_UP.test(raw)) {
    return withFix(`The ${f.node} node's tool, ${f.tools[0] ?? "?"}, is not set up on this machine.`, swap(`Use ${other ?? ""} for ${f.node}`));
  }
  return { says: `The ${f.node} node failed: ${line === "" ? "it did not say why" : line}` };
}

/** A failed run's node, the plain line about it, and the fix on offer. Undefined when the run did not fail. */
export async function diagnosisOf(db: Db, runId: string, o: { runsDir?: string; recipesDir?: string } = {}): Promise<({ node: string; errors: ReadonlyArray<string> } & Diagnosis) | undefined> {
  const node = failedNode(runId, o.runsDir);
  const run = runById(db, runId);
  if (node === undefined || run === undefined) return undefined;
  const drawn = graphOf(await loadRecipe(run.profileId, o.recipesDir)).nodes.find((n) => n.id === node);
  const { errors } = nodeTrace(db, runId, node, o.runsDir);
  return { node, errors, ...diagnose({ node, tools: drawn?.tools ?? [], offered: drawn?.offered ?? [], errors }) };
}

