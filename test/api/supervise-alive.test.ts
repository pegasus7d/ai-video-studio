import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { follow } from "@api/supervise.ts";
import * as live from "@api/live.ts";

/**
 * A quiet log is not a dead run. Wan sampling writes nothing for minutes; the API
 * declared run_mxkpkltv "gone" two minutes into its video stage while sd-cli was
 * still at 94% GPU. Silence only means dead when no process carries the run id.
 */
const home = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "avs-alive-"));
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

const seed = (runId: string): void => {
  mkdirSync(join(dir, "runs", runId), { recursive: true });
  const ev = { kind: "stage:start", stage: "video", units: 1, reused: 0, providerId: "p" };
  writeFileSync(join(dir, "runs", runId, "run.log"), `2026-12-12T00:00:00.000Z ${JSON.stringify(ev)}\n`);
  live.begin(runId, ["video"]);
};

test("a silent run whose process is alive stays running", async () => {
  process.chdir(dir);
  seed("run_quiet");
  let checks = 0;
  // Alive for the first three stale checks, then gone.
  await follow("run_quiet", 5, 10, 0, () => ++checks <= 3);
  expect(checks).toBe(4);
  expect(live.get("run_quiet")?.status).toBe("failed");
});

test("a silent run with no process is marked interrupted at once", async () => {
  process.chdir(dir);
  seed("run_dead");
  await follow("run_dead", 5, 10, 0, () => false);
  expect(live.get("run_dead")?.status).toBe("failed");
});
