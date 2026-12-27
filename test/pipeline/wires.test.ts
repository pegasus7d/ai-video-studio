import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { applyOps } from "@core/recipe.ts";
import { runPipeline } from "@pipeline/run.ts";

/** ADR 0045: a recipe's `wires` narrow what a stage reads. The run is the same run. */
const dir = mkdtempSync(join(tmpdir(), "wires-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = async (runId: string, cut: boolean) => {
  const base = await loadProfile("profiles/mock.yaml");
  const folded = applyOps(base, cut ? [{ op: "unwire", from: "stt", to: "compose" }] : []);
  if (!folded.ok) throw new Error(folded.message);
  return runPipeline({
    db: createDb(join(dir, `${runId}.db`)), profile: folded.recipe, format: await loadFormat("formats/demo.yaml"),
    projectId: "p", runId, workDir: join(dir, runId), artifactsDir: join(dir, "art"),
    seed: 0, topic: "t", targetMinutes: 1,
  });
};

test("a cut wire: the node plans without that input, and the film is still made", async () => {
  const [whole, cut] = [await run("run_whole", false), await run("run_cut", true)];
  expect(cut.failed).toEqual([]);
  expect(cut.artifacts.get("render")?.length).toBe(1);
  const input = (r: typeof whole) => r.artifacts.get("compose")?.[0]?.inputHash;
  expect(input(cut)).toBeDefined();
  expect(input(cut)).not.toBe(input(whole));
});
