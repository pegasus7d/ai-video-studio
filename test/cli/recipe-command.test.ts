import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile, loadRecipe } from "@core/config/load.ts";
import { putRun } from "@core/manifest.ts";
import { runPipeline } from "@pipeline/run.ts";
import { graphCommand, recipeCommand } from "@cli/recipe-command.ts";

/** Owner, 2026-12-27: the workflow from the CLI, for an agent to debug with. The same ops and checks as the chat and the hand. */
const dir = mkdtempSync(join(tmpdir(), "recipe-cli-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const recipesDir = join(dir, "recipes");
const dbPath = join(dir, "m.db");
const ran: string[][] = [];
const recipe = (...args: string[]) => recipeCommand(args, { recipesDir, run: async (argv) => { ran.push(argv); return 0; } });

describe("avs recipe list / show", () => {
  test("list names the profiles and the saved recipes", async () => {
    const r = await recipe("list");
    expect(r.code).toBe(0);
    expect(r.out.split("\n")).toContain("mock");
    expect(r.out).not.toContain(".work");
  });
  test("show: every node with its tool, settings and inputs, as text", async () => {
    const r = await recipe("show", "animated-3d");
    expect(r.out).toMatch(/video\s+on\s+sdcpp\/minimax-h3\s+.*takes=2.*<- beats, image, tts, motion/u);
    expect(r.out).toMatch(/finish\s+off/u);
  });
  test("show --json is the graph the page draws", async () => {
    const g = JSON.parse((await recipe("show", "mock", "--json")).out) as { id: string; nodes: Array<{ id: string }>; wires: unknown[] };
    expect(g.id).toBe("mock");
    expect(g.nodes.map((n) => n.id)).toContain("render");
    expect(g.wires.length).toBeGreaterThan(5);
  });
  test("a recipe that is not there is an error with the name", async () => {
    const r = await recipe("show", "nope");
    expect(r.code).toBe(2);
    expect(r.out).toContain("nope");
  });
});

describe("avs recipe check", () => {
  test("a sound recipe: every node that runs is ok", async () => {
    const r = await recipe("check", "mock");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/tts\s+ok/u);
    expect(r.out).not.toMatch(/music/u);
  });
  test("a broken one names the node and the reason, and exits 1", async () => {
    mkdirSync(recipesDir, { recursive: true });
    writeFileSync(join(recipesDir, "broken.yaml"), "id: broken\nroute:\n  script: [fixture]\n  beats: [none]\n  tts: [mlx/whisper-small]\n  render: [mock/render]\nproviders:\n  mock/tts: { wordsPerMinute: fast }\n");
    const r = await recipe("check", "broken");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/tts\s+PROBLEM.*mlx\/whisper-small is not a tts tool/u);
    expect(r.out).toMatch(/tts\s+PROBLEM.*needs beats, which is off/u);
  });
});

describe("avs recipe edit", () => {
  test("an op on a profile needs a name to save under: profiles are not written by the app", async () => {
    const r = await recipe("edit", "animated-3d", "set", "sdcpp/minimax-h3", "takes=1");
    expect(r.code).toBe(2);
    expect(r.out).toContain("--as");
  });
  test("--as saves the changed recipe; editing that one again writes it in place", async () => {
    expect((await recipe("edit", "animated-3d", "--as", "one-take", "set", "sdcpp/minimax-h3", "takes=1")).code).toBe(0);
    expect((await loadRecipe("one-take", recipesDir)).providers["sdcpp/minimax-h3"]?.["takes"]).toBe(1);
    const again = await recipe("edit", "one-take", "set sdcpp/minimax-h3 quality=preview", "on finish");
    expect(again.out).toContain("finish is on");
    const saved = await loadRecipe("one-take", recipesDir);
    expect([saved.providers["sdcpp/minimax-h3"]?.["quality"], saved.route["finish"]]).toEqual(["preview", ["comfy/finish"]]);
  });
  test("every op: tool, off, wire, unwire", async () => {
    const r = await recipe("edit", "base", "--as", "quiet", "tool tts mlx/kokoro,mock/tts", "off music", "unwire music compose");
    expect(r.code).toBe(0);
    const saved = await loadRecipe("quiet", recipesDir);
    expect([saved.route["tts"], saved.route["music"]]).toEqual([["mlx/kokoro", "mock/tts"], ["none"]]);
    expect(saved.wires?.["compose"]).not.toContain("music");
    expect((await recipe("edit", "quiet", "wire music compose")).code).toBe(0);
  });
  test("nodes (ADR 0049): add one, set its own setting, name it, see it, remove it", async () => {
    const made = await recipe("edit", "mock", "--as", "two-pass", "tool video mock/video", "tool finish mock/finish", "add-node like=finish");
    expect(made.code).toBe(0);
    expect((await recipe("edit", "two-pass", "set mock/finish scale=4 finish-2", "rename finish-2 Big pass")).code).toBe(0);
    const saved = await loadRecipe("two-pass", recipesDir);
    expect(saved.nodes?.["finish-2"]).toEqual({ kind: "finish", tools: ["mock/finish"], settings: { scale: 4 }, name: "Big pass" });
    expect((await recipe("show", "two-pass")).out).toMatch(/finish-2\s+on\s+mock\/finish\s+scale=4\s+<- beats, image, finish/u);
    expect((await recipe("check", "two-pass")).out).toMatch(/finish-2\s+ok/u);
    const refused = await recipe("edit", "two-pass", "add-node finish after=script");
    expect([refused.code, refused.out]).toEqual([1, expect.stringMatching(/script gives none of those/u)]);
    expect((await recipe("edit", "two-pass", "remove-node finish-2")).code).toBe(0);
    expect((await loadRecipe("two-pass", recipesDir)).nodes).toBeUndefined();
  });
  test("add-workflow: a workflow file as a step, or the reason it cannot be one", async () => {
    expect((await recipe("edit", "mock", "--as", "flow", "tool video mock/video", "add-workflow test/fixtures/comfy/post_api.json after=video")).code).toBe(0);
    expect((await loadRecipe("flow", recipesDir)).nodes?.["workflow-1"]).toMatchObject({ kind: "workflow", name: "post api" });
    const bad = await recipe("edit", "flow", "add-workflow test/fixtures/comfy/post_api.json after=image");
    expect([bad.code, bad.out]).toEqual([1, "refused: this workflow needs a clip, and image gives a picture\n"]);
    expect((await recipe("edit", "flow", "add-workflow test/fixtures/comfy/nope.json after=video")).out).toBe("refused: test/fixtures/comfy/nope.json is not there\n");
  });
  test("a refused op is the same refusal the chat gives, and nothing is written", async () => {
    const r = await recipe("edit", "one-take", "wire", "tts", "render");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/render takes compose, not tts/u);
    expect((await recipe("edit", "one-take", "explode everything")).code).toBe(2);
  });
});

describe("avs recipe estimate / run", () => {
  test("estimate: the Colab units for a film this long", async () => {
    expect((await recipe("estimate", "animated-3d", "--minutes", "0.5")).out).toMatch(/about 7\.\d units/u);
    expect((await recipe("estimate", "mock")).out).toMatch(/no Colab units/u);
  });
  test("run is `avs run` with that recipe", async () => {
    expect((await recipe("run", "one-take", "fixtures/demo", "--format", "demo")).code).toBe(0);
    expect(ran.at(-1)).toEqual(["run", "fixtures/demo", "--profile", "one-take", "--format", "demo"]);
    expect((await recipe("run", "one-take")).code).toBe(2);
  });
});

describe("avs graph --run", () => {
  const db = createDb(dbPath);
  const graph = (...args: string[]) => graphCommand(args, { dbPath, runsDir: join(dir, "runs"), recipesDir });
  test("each node of a run: status, time, units and what it made", async () => {
    await runPipeline({
      db, profile: await loadProfile("profiles/mock.yaml"), format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_ok", workDir: join(dir, "run_ok"), artifactsDir: join(dir, "art"), seed: 0, topic: "t", targetMinutes: 1,
    });
    const r = await graph("--run", "run_ok");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/tts\s+done\s+.*8\/8 units.*mock\/tts/u);
    expect(r.out).toMatch(/music\s+off/u);
    const j = JSON.parse((await graph("--run", "run_ok", "--json")).out) as { nodes: Array<{ node: string; status: string; outputs: string[] }>; failed?: unknown };
    expect(j.nodes.find((n) => n.node === "image")).toMatchObject({ status: "done" });
    expect(j.nodes.find((n) => n.node === "image")!.outputs.length).toBe(8);
    expect(j.failed).toBeUndefined();
  });
  test("a failed run: the node it stopped at, the plain reason the chat gives, the fix and the raw error", async () => {
    putRun(db, { runId: "run_bad", projectId: "p", profileId: "mock", formatId: "demo", topic: "t", sources: "", targetMinutes: 1, seed: 0, fixtureDir: "", edits: "{}", animate: "hero", fromRun: "", fromNode: "", startedAt: new Date() });
    mkdirSync(join(dir, "runs", "run_bad"), { recursive: true });
    writeFileSync(join(dir, "runs", "run_bad", "run.log"), [
      { kind: "unit:error", stage: "script", unitId: "script-0000", error: "fixture script.txt unreadable: Error: ENOENT" },
      { kind: "run:end", status: "failed", outputs: [] },
    ].map((l) => `2026-12-27T08:00:00.000Z ${JSON.stringify(l)}`).join("\n"));
    const r = await graph("--run", "run_bad");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/script\s+failed/u);
    expect(r.out).toContain("The script node reads a script from a file, and this film has none.");
    expect(r.out).toContain("fix: avs recipe edit mock --as <name> tool script ollama/qwen");
    expect(r.out).toContain("fixture script.txt unreadable");
  });
  test("no such run", async () => expect((await graph("--run", "run_nope")).code).toBe(2));
});

test("show prints a setting that is a list of values as JSON, not [object Object]", async () => {
  const out = (await Promise.all(["hybrid", "animated-3d", "fast", "voiced"].map((id) => recipeCommand(["show", id])))).map((s) => s.out).join("");
  expect(out).not.toContain("[object Object]");
  expect(out).toMatch(/modelFor=\{/u);
});
