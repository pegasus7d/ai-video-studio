import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import * as live from "@api/live.ts";
import { realDeps, stopRun } from "@api/stop-run.ts";

test("a running run is stopped and reads as ended", () => {
  live.begin("run_stop1", ["image"]);
  const killed: number[] = [];
  const res = stopRun("run_stop1", { find: () => [111, 222], kill: (p) => killed.push(p) });
  expect(res.status).toBe(200);
  expect(killed).toEqual([111, 222]);
  expect(live.get("run_stop1")?.status).toBe("failed");
});

test("a finished run is not stopped twice", () => {
  live.begin("run_stop2", ["image"]);
  live.finish("run_stop2", "done", []);
  expect(stopRun("run_stop2", { find: () => [1], kill: () => { throw new Error("no"); } }).status).toBe(409);
});

test("an unknown run is a 404", () => {
  expect(stopRun("run_nope", realDeps).status).toBe(404);
});

test("the real finder takes the bun process and its sidecar child with it", async () => {
  // A detached bun carrying --run-id, with a child standing in for a model sidecar.
  const parent = spawn("bun", ["-e", "require('node:child_process').spawn('sleep',['30'],{stdio:'ignore'}); setTimeout(()=>{},30000)", "--run-id", "run_stop3"],
    { detached: true, stdio: "ignore" });
  await Bun.sleep(400);
  const pids = realDeps.find("run_stop3");
  expect(pids).toContain(parent.pid!);
  const gone = new Promise((r) => parent.on("exit", r));
  for (const pid of pids) realDeps.kill(pid);
  await gone;
  await Bun.sleep(200);
  const left = Bun.spawnSync(["pgrep", "-g", String(parent.pid)]).stdout.toString().trim();
  expect(left).toBe("");
});
