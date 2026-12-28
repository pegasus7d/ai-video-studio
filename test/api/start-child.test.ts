import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as live from "@api/live.ts";
import { startChild } from "@api/start-child.ts";
import { stopRun } from "@api/stop-run.ts";

/** A run whose process is gone says so at once, and why: run_my5rv2pz left an empty spawn.err and nothing else. */
const home = process.cwd(), dir = mkdtempSync(join(tmpdir(), "avs-child-"));
beforeAll(() => { process.chdir(dir); });
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

const begin = (id: string) => { mkdirSync(join("runs", id), { recursive: true }); live.begin(id, ["compose"]); };
async function over(id: string) {
  for (let i = 0; i < 80 && live.get(id)?.status === "running"; i += 1) await Bun.sleep(50);
  return live.get(id);
}
const log = (id: string) => readFileSync(join("runs", id, "run.log"), "utf8");

test("a child that dies before its first line: its own words", async () => {
  begin("run_c1");
  startChild("run_c1", ["-e", "console.error('no such recipe'); process.exit(3)"]);
  expect(await over("run_c1")).toMatchObject({ status: "failed", reason: expect.stringContaining("no such recipe") });
  expect(log("run_c1")).toContain('"kind":"run:end"');
});

test("one that is killed, and said nothing", async () => {
  begin("run_c2");
  startChild("run_c2", ["-e", "process.kill(process.pid, 'SIGKILL')"]);
  expect(await over("run_c2")).toMatchObject({ status: "failed", reason: expect.stringContaining("SIGKILL") });
});

test("one that could not be started at all", async () => {
  begin("run_c3");
  startChild("run_c3", [], "no-such-program-here");
  expect(await over("run_c3")).toMatchObject({ status: "failed", reason: expect.stringContaining("could not be started") });
});

test("one that finished has the last word", async () => {
  begin("run_c4");
  const end = JSON.stringify({ kind: "run:end", status: "done", outputs: ["/f.mp4"] });
  writeFileSync("end.txt", `2026-12-27T00:00:00.000Z ${end}\n`);
  startChild("run_c4", ["-e", "require('fs').copyFileSync('end.txt','runs/run_c4/run.log')"]);
  expect(await over("run_c4")).toMatchObject({ status: "done", outputs: ["/f.mp4"] });
  expect(log("run_c4").match(/run:end/gu)).toHaveLength(1);
});

test("stopped before its first line: on disk, and said as what it was", () => {
  begin("run_c5");
  stopRun("run_c5", { find: () => [], kill: () => undefined });
  expect(live.get("run_c5")).toMatchObject({ status: "failed", reason: "You stopped it before it began." });
  expect(log("run_c5")).toContain("You stopped it before it began.");
});

test("a run whose folder is deleted before its process ends is let go quietly", async () => {
  mkdirSync(join(dir, "runs", "run_c9"), { recursive: true });
  // Its own process: an error thrown on exit belongs to no test, and would fail whichever one is running.
  const code = `const { startChild } = await import(${JSON.stringify(join(import.meta.dir, "../../src/api/start-child.ts"))});
    startChild("run_c9", ["0.3"], "sleep");
    require("node:fs").rmSync("runs/run_c9", { recursive: true });
    setTimeout(() => process.exit(0), 900);`;
  const p = Bun.spawn(["bun", "--tsconfig-override", join(import.meta.dir, "../../tsconfig.json"), "-e", code], { cwd: dir, stderr: "pipe" });
  expect([await p.exited, await new Response(p.stderr).text()]).toEqual([0, ""]);
});
