import { existsSync, readdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as live from "@api/live.ts";
import { applyLog } from "@api/run-log-parse.ts";
import { realDeps } from "@api/stop-run.ts";

/**
 * Watching a run: tail its log, notice when it dies, rebuild state on boot.
 *
 * Split from starting one (`spawn-run.ts`) at the 200-line budget, on the seam
 * that was already there. Starting a render is a one-shot act; watching is a
 * loop that outlives it, and a server restart does only the second.
 *
 * It used to run inside the server, so restarting the server to pick up a UI change
 * killed whatever was rendering — a fifteen-minute run was lost that way. The CLI
 * already writes every event to runs/<id>/run.log as JSONL, which makes the log the
 * interface: the child owns the work, the server only reads. A server restart now
 * costs nothing, and state is rebuilt from the same logs on boot.
 */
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

/**
 * Tail runs/<id>/run.log until it carries a terminal record.
 *
 * Polling rather than fs.watch: the file is appended by another process, watch
 * semantics differ across platforms, and a render emits tens of events over minutes.
 * A second of latency on a fifteen-minute job is not worth the sharper edges.
 */
export async function follow(
  runId: string, intervalMs = 1000, graceMs = 120_000, alreadyApplied = 0,
  alive: (runId: string) => boolean = (id) => realDeps.find(id).length > 0,
): Promise<void> {
  const path = join(resolve("runs", runId), "run.log");
  // Bytes the caller has already fed in. Without this the first poll re-reads the
  // whole log, counts it as progress, and resets the staleness clock — which is
  // why seeding the clock from the file's mtime was not enough on its own.
  let consumed = alreadyApplied;
  // Seeded from the LOG, not from now. Starting the clock at boot meant a run
  // killed an hour ago kept a fresh server busy for two more minutes — and the
  // chat refuses a second render while one is going, so the product was locked
  // out by a corpse until the grace period expired.
  let lastProgress = existsSync(path) ? statSync(path).mtimeMs : Date.now();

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

    // Quiet for longer than a FLUX image takes. Only dead if no process carries the
    // run id: a Wan clip samples for minutes without writing a line.
    if (isStale(lastProgress, graceMs)) {
      if (alive(runId)) { lastProgress = Date.now(); continue; }
      markInterrupted(runId);
      return;
    }
    await Bun.sleep(intervalMs);
  }
}

/**
 * Run directories that actually hold a log, newest last, capped.
 *
 * Filter THEN take. Taking the last twenty directories and skipping the logless
 * ones afterwards meant forty empty dirs — left behind by a test that spawns a
 * child with a bogus profile — crowded out every real run, and the rail went blank
 * while seventeen logs sat on disk.
 */
export function withLogs(root: string, limit: number): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((d) => d.startsWith("run_") && existsSync(join(root, d, "run.log")))
    .sort()
    .slice(-limit);
}

/**
 * Rebuild run views from logs on disk, so a restarted server still shows history —
 * and resumes following anything that was still going.
 */
export async function rehydrate(stages: ReadonlyArray<string>, limit = 20): Promise<void> {
  const root = resolve("runs");
  if (!existsSync(root)) return;
  for (const runId of withLogs(root, limit)) {
    const path = join(root, runId, "run.log");
    live.begin(runId, stages);
    const text = await readFile(path, "utf8").catch(() => "");
    const { ended } = applyLog(runId, text);
    // Still open: either it is genuinely running, or the process died with the old
    // server. Following it settles which — and it must not re-read what was just
    // applied, or a run that died an hour ago looks like one that wrote a moment
    // ago, and the chat refuses every new render for two minutes after each boot.
    if (!ended) void follow(runId, 1000, 120_000, Buffer.byteLength(text, "utf8"));
  }
}
