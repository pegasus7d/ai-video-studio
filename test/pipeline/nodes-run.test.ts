import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { artifactsUsedBy, stageRunsFor } from "@core/manifest.ts";
import { nodeTrace } from "@core/node-trace.ts";
import { applyOps, type RecipeOp } from "@core/recipe.ts";
import { runPipeline } from "@pipeline/run.ts";

/** ADR 0049: the run walks nodes. Two of one kind each make their own, and a pass hands on what it repainted. */
const dir = mkdtempSync(join(tmpdir(), "nodes-run-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const START: RecipeOp[] = [{ op: "tool", node: "video", tools: ["mock/video"] }, { op: "tool", node: "finish", tools: ["mock/finish"] }];
const run = async (runId: string, ops: RecipeOp[]) => {
  const folded = applyOps({ ...(await loadProfile("profiles/mock.yaml")), animate: "all" }, [...START, ...ops]);
  if (!folded.ok) throw new Error(folded.message);
  const db = createDb(join(dir, `${runId}.db`));
  const result = await runPipeline({
    db, profile: folded.recipe, format: await loadFormat("formats/demo.yaml"),
    projectId: "p", runId, workDir: join(dir, runId), artifactsDir: join(dir, runId, "art"),
    seed: 0, topic: "t", targetMinutes: 1,
  });
  return { db, result };
};
const clipOf = (a: { out: unknown } | undefined): string => (a?.out as { clipPath: string }).clipPath;

test("two Finish passes: the second repaints the first's clips, and the film is cut from the second's", async () => {
  const { db, result } = await run("run_two", [
    { op: "add-node", like: "finish" }, { op: "set", node: "finish-2", provider: "mock/finish", key: "scale", value: 4 },
  ]);
  expect(result.failed).toEqual([]);
  const [video, first, second] = ["video", "finish", "finish-2"].map((id) => result.artifacts.get(id) ?? []);
  expect(video!.length).toBeGreaterThan(0);
  expect(second!.map((a) => a.unitId)).toEqual(video!.map((a) => a.unitId.replace("video", "finish-2")));
  // Each pass left its line in the clip, in order.
  const text = readFileSync(clipOf(second![0]), "utf8").trim().split("\n");
  expect(text.slice(1)).toEqual([`finished x2 as ${first![0]!.unitId}`, `finished x4 as ${second![0]!.unitId}`]);
  expect(clipOf(second![0])).not.toBe(clipOf(first![0]));
  // The edit holds the second pass's clip, not the first's.
  const timeline = JSON.stringify(result.artifacts.get("compose")?.[0]?.out);
  expect(timeline).toContain(clipOf(second![0]).split("/").at(-1)!);
  expect(timeline).not.toContain(clipOf(first![0]).split("/").at(-1)!);
  // The run is kept by node: a row and a trace for each.
  expect(stageRunsFor(db, "run_two").map((s) => s.stage)).toContain("finish-2");
  expect(nodeTrace(db, "run_two", "finish-2", join(dir, "runs")).units.length).toBe(second!.length);
  expect(nodeTrace(db, "run_two", "finish", join(dir, "runs")).units.length).toBe(first!.length);
  expect(artifactsUsedBy(db, "run_two").filter((a) => a.stage === "finish").length).toBe(first!.length + second!.length);
});

test("two Pictures nodes each make their own pictures, and the film uses the one it is wired to", async () => {
  const { result } = await run("run_side", [{ op: "add-node", kind: "image" }, { op: "wire", from: "image-2", to: "compose" }]);
  expect(result.failed).toEqual([]);
  const [one, two] = [result.artifacts.get("image") ?? [], result.artifacts.get("image-2") ?? []];
  expect(two.length).toBe(one.length);
  expect(two.map((a) => a.paths[0])).not.toEqual(one.map((a) => a.paths[0]));
  const timeline = JSON.stringify(result.artifacts.get("compose")?.[0]?.out);
  expect(timeline).toContain(two[0]!.paths[0]!.split("/").at(-1)!);
});

test("a recipe with no added node runs every stage in the order it always did", async () => {
  const { db, result } = await run("run_plain", []);
  expect(result.failed).toEqual([]);
  const ran = stageRunsFor(db, "run_plain").map((s) => s.stage);
  expect(ran.indexOf("video")).toBeLessThan(ran.indexOf("finish"));
  expect(ran.at(-1)).toBe("render");
});

test("a workflow node between Video and Finish: Finish works on what the workflow made, at the shot's own length", async () => {
  const { db, result } = await run("run_flow", [{ op: "add-node", kind: "workflow", after: "video", tools: ["mock/pass"], settings: { medium: "clip" } }]);
  expect(result.failed).toEqual([]);
  const [video, flow, finish] = ["video", "workflow-1", "finish"].map((id) => result.artifacts.get(id) ?? []);
  expect(flow!.map((a) => a.unitId)).toEqual(video!.map((a) => a.unitId.replace("video", "workflow-1")));
  expect(readFileSync(clipOf(finish![0]), "utf8").trim().split("\n").slice(1)).toEqual([`passed as ${flow![0]!.unitId}`, `finished x2 as ${finish![0]!.unitId}`]);
  expect(stageRunsFor(db, "run_flow").map((s) => s.stage)).toContain("workflow-1");
});

test("a picture workflow after Pictures: the film is cut from its pictures", async () => {
  const { result } = await run("run_pic", [{ op: "add-node", kind: "workflow", after: "image", tools: ["mock/pass"], settings: { medium: "picture" } }]);
  expect(result.failed).toEqual([]);
  const flow = result.artifacts.get("workflow-1") ?? [];
  expect(flow.length).toBe((result.artifacts.get("image") ?? []).length);
  expect(JSON.stringify(result.artifacts.get("compose")?.[0]?.out)).toContain(flow[0]!.paths[0]!.split("/").at(-1)!);
});
