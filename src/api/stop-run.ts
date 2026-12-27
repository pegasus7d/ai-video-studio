import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import * as live from "@api/live.ts";

/**
 * Stop a run: its CLI process and every model sidecar under it.
 *
 * A run is spawned detached, so its process is a group leader and the sidecars it
 * starts share its group: one signal to the group stops FLUX, Kokoro and the rest.
 * Found by `--run-id <id>` on a bun command line (new runs and redos both carry it),
 * so this works for runs started before a server restart too. A shell whose text
 * merely mentions the id is not a bun process and is left alone.
 *
 * The end is also written to the run's own log, because the log is what a restarted
 * server replays — without it the run would come back as "running".
 */
export interface StopDeps {
  readonly find: (runId: string) => number[];
  readonly kill: (pid: number) => void;
}

export const realDeps: StopDeps = {
  find: (runId) => {
    const out = spawnSync("pgrep", ["-f", "--", `--run-id ${runId}`], { encoding: "utf8" }).stdout ?? "";
    return out.split("\n").map(Number).filter((pid) => pid > 0).filter((pid) => {
      const cmd = spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout ?? "";
      return /^\S*bun\s/u.test(cmd.trim());
    });
  },
  kill: (pid) => {
    try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ } }
  },
};

export function stopRun(runId: string, deps: StopDeps = realDeps): { status: number; body: object } {
  const run = live.get(runId);
  if (run === undefined) return { status: 404, body: { error: "no such run" } };
  if (run.status !== "running") return { status: 409, body: { error: `already ${run.status}` } };
  const pids = deps.find(runId);
  for (const pid of pids) deps.kill(pid);
  const dir = resolve("runs", runId), log = join(dir, "run.log");
  const why = existsSync(log) ? "You stopped it." : "You stopped it before it began.";
  if (existsSync(dir)) {
    appendFileSync(log, `${new Date().toISOString()} ${JSON.stringify({ kind: "run:end", status: "failed", outputs: [], error: why })}\n`);
  }
  live.finish(runId, "failed", [], Date.now(), why);
  return { status: 200, body: { stopped: pids.length } };
}
