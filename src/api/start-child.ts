import { spawn } from "node:child_process";
import { appendFileSync, existsSync, openSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as live from "@api/live.ts";
import { follow } from "@api/supervise.ts";

/**
 * The CLI process behind a run, first render or re-render: started detached, so it outlives
 * the server, then watched through its log.
 *
 * Its end is watched too. One that dies before its first line leaves no log, and the only
 * symptom was a run that never began until two minutes of silence gave it up.
 */
export function startChild(runId: string, argv: ReadonlyArray<string>, program = "bun"): void {
  const dir = resolve("runs", runId);
  const errors = join(dir, "spawn.err"), log = join(dir, "run.log");
  // stderr to a file, not /dev/null: it is all a child that dies early has to say.
  const child = spawn(program, [...argv], { cwd: process.cwd(), detached: true, stdio: ["ignore", "ignore", openSync(errors, "a")] });
  const ended = (why: string): void => {
    if (live.get(runId)?.status !== "running") return;
    if (existsSync(log) && readFileSync(log, "utf8").includes('"kind":"run:end"')) return;
    // Into the log, which is what `follow` reads now and a restarted server reads later.
    appendFileSync(log, `${new Date().toISOString()} ${JSON.stringify({ kind: "run:end", status: "failed", outputs: [], error: why })}\n`);
  };
  child.on("error", (err) => { ended(`It could not be started: ${err.message}`); });
  child.on("exit", (code, signal) => {
    if (!existsSync(errors)) return; // the run was deleted while its process was still ending
    const said = readFileSync(errors, "utf8").trim().split("\n").at(-1)?.slice(0, 300) ?? "";
    ended(signal !== null ? `Its process was killed (${signal}), by the system or by hand.` : `It ended with code ${code ?? "?"}${said === "" ? " and said nothing" : `: ${said}`}`);
  });
  child.unref();
  void follow(runId);
}
