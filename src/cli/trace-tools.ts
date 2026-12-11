import type { Db } from "@core/db/client.ts";
import { toolCallsFor } from "@core/tool-log.ts";

/**
 * `avs trace --tools --turn <id>` — what a director actually did.
 *
 * The payoff of recording every call. "Why did it cut shot 3" stops being a guess:
 * you can see what it read first, what it was refused and how long each step took.
 * Refusals are printed as loudly as successes — a turn that tried three illegal ops
 * before a legal one is a PROMPT problem, and that is invisible if only the last
 * call is shown.
 */
export interface TraceToolsOptions {
  readonly turnId: string;
  readonly json?: boolean;
}

export function traceTools(
  db: Db, opts: TraceToolsOptions,
): { text: string; found: boolean } {
  const rows = toolCallsFor(db, opts.turnId);
  if (rows.length === 0) {
    return { text: `no tool calls recorded for turn ${opts.turnId}\n`, found: false };
  }
  if (opts.json === true) {
    return { text: `${JSON.stringify(rows, null, 2)}\n`, found: true };
  }

  const width = Math.max(...rows.map((r) => r.tool.length));
  const lines = rows.map((r) => {
    const head =
      `  [${String(r.seq).padStart(2)}] ${r.tool.padEnd(width)} ` +
      `${String(r.durationMs).padStart(6)} ms  ${r.ok ? "ok" : r.code ?? "failed"}`;
    // The detail of a refusal is the whole reason to keep it, so it gets its own line
    // rather than being truncated into the column above.
    return r.ok ? head : `${head}\n${" ".repeat(width + 10)}${r.detail ?? ""}`;
  });

  const failed = rows.filter((r) => !r.ok).length;
  const spent = rows.reduce((n, r) => n + r.durationMs, 0);
  return {
    text: [
      `turn ${opts.turnId} · ${rows.length} calls, ${failed} refused · ${spent} ms · ${rows[0]?.caller ?? "?"}`,
      "",
      ...lines,
      "",
    ].join("\n"),
    found: true,
  };
}
