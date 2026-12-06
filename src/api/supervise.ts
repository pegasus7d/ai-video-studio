import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { RunEvent } from "@pipeline/run.ts";
import * as live from "@api/live.ts";

/**
 * Run the pipeline as a CHILD PROCESS and follow its log.
 *
 * It used to run inside the server, so restarting the server to pick up a UI change
 * killed whatever was rendering — a fifteen-minute run was lost that way. The CLI
 * already writes every event to runs/<id>/run.log as JSONL, which makes the log the
 * interface: the child owns the work, the server only reads. A server restart now
 * costs nothing, and state is rebuilt from the same logs on boot.
 */
export interface SpawnOptions {
  runId: string;
  profileId: string;
  formatId: string;
  projectId: string;
  fixtureDir: string;
  minutes: number;
  stages: ReadonlyArray<string>;
}

/** A line of run.log is an ISO timestamp, a space, then JSON. */
export type LogRecord =
  | { kind: "event"; event: RunEvent }
  | { kind: "end"; status: "done" | "failed"; outputs: string[] };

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
  const kind = record["kind"];
  if (kind === "run:end") {
    return {
      kind: "end",
      status: record["status"] === "failed" ? "failed" : "done",
      outputs: Array.isArray(record["outputs"]) ? record["outputs"] as string[] : [],
    };
  }
  if (typeof kind !== "string" || !kind.includes(":")) return undefined;
  return { kind: "event", event: parsed as RunEvent };
}

/** Apply a whole log to a run's view. Used both for tailing and for rebuilding. */
export function applyLog(runId: string, text: string): { ended: boolean } {
  let ended = false;
  for (const line of text.split("\n")) {
    const record = parseLogLine(line);
    if (record === undefined) continue;
    if (record.kind === "end") {
      live.finish(runId, record.status, record.outputs);
      ended = true;
    } else {
      live.apply(runId, record.event);
    }
  }
  return { ended };
}

/**
 * Has this log stopped being written to?
 *
 * The grace period has to clear the longest legitimate silence in a run, and that is
 * one FLUX image at ~65s — call it two minutes. Shorter and a working render gets
 * declared dead between frames.
 */
export function isStale(lastWriteMs: number, graceMs = 120_000): boolean {
  return Date.now() - lastWriteMs > graceMs;
}

/**
 * Mark a run whose process is gone.
 *
 * A killed render leaves no terminal record, so without this it sits on "running"
 * forever — which is exactly what two runs did after a server restart, with no process
 * behind either of them. Failing honestly beats a spinner that means nothing.
 */
export function markInterrupted(runId: string): void {
  const run = live.get(runId);
  if (run === undefined || run.status !== "running") return;
  for (const stage of run.stages) {
    if (stage.status === "running") {
      live.apply(runId, {
        kind: "unit:error",
        stage: stage.stage,
        unitId: "-",
        error: "interrupted — the render process is gone (server restart, or it was killed)",
      });
    }
  }
  live.finish(runId, "failed", []);
}

export function spawnRun(opts: SpawnOptions): void {
  live.begin(opts.runId, opts.stages);
  mkdirSync(resolve("runs", opts.runId), { recursive: true });
  const child = spawn(
    "bun",
    [
      "run", "src/cli/index.ts", "run", opts.fixtureDir,
      "--profile", opts.profileId,
      "--format", opts.formatId,
      "--project", opts.projectId,
      "--minutes", String(opts.minutes),
      "--run-id", opts.runId,
    ],
    // detached + unref: the render outlives the server. That is the entire point.
    // stderr goes to a file rather than /dev/null: a child that dies before it can
    // write its own run.log otherwise leaves NOTHING, and the only symptom is a run
    // that never starts. That happened.
    {
      cwd: process.cwd(), detached: true,
      stdio: ["ignore", "ignore", openSync(join(resolve("runs", opts.runId), "spawn.err"), "a")],
    },
  );
  child.unref();
  void follow(opts.runId);
}

/**
 * Tail runs/<id>/run.log until it carries a terminal record.
 *
 * Polling rather than fs.watch: the file is appended by another process, watch
 * semantics differ across platforms, and a render emits tens of events over minutes.
 * A second of latency on a fifteen-minute job is not worth the sharper edges.
 */
export async function follow(runId: string, intervalMs = 1000, graceMs = 120_000): Promise<void> {
  const path = join(resolve("runs", runId), "run.log");
  let consumed = 0;
  let lastProgress = Date.now();

  for (;;) {
    if (existsSync(path)) {
      const text = await readFile(path, "utf8").catch(() => "");
      // Only feed whole lines; a trailing partial is re-read next tick.
      const cut = text.lastIndexOf("\n") + 1;
      if (cut > consumed) {
        const { ended } = applyLog(runId, text.slice(consumed, cut));
        consumed = cut;
        lastProgress = Date.now();
        if (ended) return;
      }
    }
    const run = live.get(runId);
    if (run !== undefined && run.status !== "running") return;

    // Nothing new for longer than a FLUX image takes: the writer is gone. Saying so
    // beats polling a dead run until the process exits.
    if (isStale(lastProgress, graceMs)) {
      markInterrupted(runId);
      return;
    }
    await Bun.sleep(intervalMs);
  }
}

/**
 * Rebuild run views from logs on disk, so a restarted server still shows history —
 * and resumes following anything that was still going.
 */
export async function rehydrate(stages: ReadonlyArray<string>, limit = 20): Promise<void> {
  const root = resolve("runs");
  if (!existsSync(root)) return;
  const ids = (await readdir(root).catch(() => []))
    .filter((d) => d.startsWith("run_"))
    .sort()
    .slice(-limit);

  for (const runId of ids) {
    const path = join(root, runId, "run.log");
    // A run directory with no log came from the old in-process path, which wrote none.
    // There is nothing to rebuild and no process to find; skipping is the only honest
    // option, and it is why those runs became ghosts in the first place.
    if (!existsSync(path)) continue;
    live.begin(runId, stages);
    const { ended } = applyLog(runId, await readFile(path, "utf8").catch(() => ""));
    // Still open: either it is genuinely running, or the process died with the old
    // server. Following it settles which — a dead run simply never ends, so mark it.
    if (!ended) void follow(runId);
  }
}
