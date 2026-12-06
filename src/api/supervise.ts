import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import * as live from "@api/live.ts";
import { applyLog } from "@api/run-log-parse.ts";
import { writeFixtureSync } from "@api/fixture-dir.ts";
import { copyUploadsInto } from "@api/upload-store.ts";
import { createDb } from "@core/db/client.ts";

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
  /** How many images the person asked for; one beat each. */
  images?: number;
  stages: ReadonlyArray<string>;
  /** A typed topic, written to a fixture dir before the child starts. */
  topic?: string;
  /** Reference notes for grounding; without them a local model invents history. */
  sources?: string;
  /**
   * The conversation whose attachments this run should use. Files are COPIED into
   * the run's own fixture, so a finished run does not change meaning because
   * someone detached a photograph afterwards.
   */
  threadId?: string;
  /**
   * The files the MESSAGE carried, by name. Attachments are consumed on send, so
   * a run takes those rather than everything ever attached to the conversation.
   */
  attachments?: ReadonlyArray<string>;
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
  // A typed topic becomes this run's own fixture dir, which the child then reads as
  // any other. The alternative — a second channel for topic and sources — would mean
  // two ways to say the same thing and one of them eventually rotting.
  let fixtureDir = opts.fixtureDir;
  if (opts.topic !== undefined) {
    fixtureDir = join(resolve("runs", opts.runId), "fixture");
    writeFixtureSync(fixtureDir, {
      topic: opts.topic,
      ...(opts.sources === undefined ? {} : { sources: opts.sources }),
    });
    // Attached faces, music and clips travel with the run. The CLI then points the
    // image providers at this directory, so an uploaded face beats the profile's
    // default folder — which is the whole reason uploads exist.
    if (opts.threadId !== undefined) {
      copyUploadsInto(
        createDb(join("artifacts", "manifest.db")), "uploads", opts.threadId, fixtureDir,
        opts.attachments,
      );
    }
  }
  const child = spawn(
    "bun",
    [
      "run", "src/cli/index.ts", "run", fixtureDir,
      "--profile", opts.profileId,
      "--format", opts.formatId,
      "--project", opts.projectId,
      "--minutes", String(opts.minutes),
      ...(opts.images === undefined ? [] : ["--images", String(opts.images)]),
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
    const { ended } = applyLog(runId, await readFile(path, "utf8").catch(() => ""));
    // Still open: either it is genuinely running, or the process died with the old
    // server. Following it settles which — a dead run simply never ends, so mark it.
    if (!ended) void follow(runId);
  }
}
