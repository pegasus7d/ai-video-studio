import type { RunEvent } from "@pipeline/run.ts";
import * as live from "@api/live.ts";

/**
 * Reading a run log.
 *
 * Split from `supervise.ts` because parsing a file is not supervising a process, and
 * because that module reached the 200-line cap — which is the signal it had taken on
 * a third job. The log is the only contract between a render and anything watching
 * it, so its reader is worth isolating and testing on its own.
 */
/** A line of run.log is an ISO timestamp, a space, then JSON. */
export type LogRecord =
  | { kind: "event"; event: RunEvent; at?: number }
  | { kind: "end"; status: "done" | "failed"; outputs: string[]; at?: number; error?: string };

export function parseLogLine(line: string): LogRecord | undefined {
  const brace = line.indexOf("{");
  if (brace === -1) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line.slice(brace));
  } catch {
    // A half-written final line is normal when tailing a file being appended to.
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const record = parsed as Record<string, unknown>;
  const ms = Date.parse(line.slice(0, brace).trim());
  const at = Number.isNaN(ms) ? {} : { at: ms };
  const kind = record["kind"];
  if (kind === "run:end") {
    return {
      kind: "end",
      status: record["status"] === "failed" ? "failed" : "done",
      outputs: Array.isArray(record["outputs"]) ? record["outputs"] as string[] : [],
      ...(typeof record["error"] === "string" ? { error: record["error"] } : {}),
      ...at,
    };
  }
  if (typeof kind !== "string" || !kind.includes(":")) return undefined;
  return { kind: "event", event: parsed as RunEvent, ...at };
}

/** Apply a whole log to a run's view. Used both for tailing and for rebuilding. */
export function applyLog(runId: string, text: string): { ended: boolean } {
  let ended = false;
  for (const line of text.split("\n")) {
    const record = parseLogLine(line);
    if (record === undefined) continue;
    if (record.kind === "end") {
      live.finish(runId, record.status, record.outputs, record.at, record.error);
      ended = true;
    } else {
      live.apply(runId, record.event, record.at);
    }
  }
  return { ended };
}

