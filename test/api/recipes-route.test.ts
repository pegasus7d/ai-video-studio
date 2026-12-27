import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline } from "@pipeline/run.ts";
import { appendMessage, createThread, messagesFor } from "@core/thread-store.ts";
import { recipes } from "@api/recipes.ts";
import { fixReply } from "@api/chat-recipe.ts";
import { putRun } from "@core/manifest.ts";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import readNodeLog from "@tools/read_node_log.ts";
import { snapshot, workingRecipe } from "@core/thread-recipe.ts";
import type { RecipeGraph } from "@core/recipe-graph.ts";

/** ADR 0045: a thread's recipe is its base with the thread's ops folded in. The hand and the chat write the same message. */
const dir = mkdtempSync(join(tmpdir(), "recipes-route-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const dbPath = join(dir, "m.db");
const db = createDb(dbPath);
const app = recipes({ dbPath, recipesDir: join(dir, "recipes"), runsDir: join(dir, "runs") });
const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const on = (base: string): string => {
  const id = createThread(db, "t");
  appendMessage(db, { threadId: id, role: "studio", payload: JSON.stringify({ kind: "recipe", base, ops: [], described: [], by: "hand" }) });
  return id;
};
type View = { base: string; edited: boolean; graph: RecipeGraph };

describe("GET /threads/:id/recipe", () => {
  test("a thread nobody touched shows the painted pipeline", async () => {
    const v = await (await app.request(`/threads/${createThread(db, "t")}/recipe`)).json() as View;
    expect(v.base).toBe("animated-3d");
    expect(v.edited).toBe(false);
    expect(v.graph.nodes.find((n) => n.id === "video")?.tools).toEqual(["sdcpp/minimax-h3"]);
  });
});

describe("POST /threads/:id/recipe/ops", () => {
  test("a hand edit is kept, folded into the graph, and said in the thread", async () => {
    const id = on("animated-3d");
    const res = await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "set", provider: "sdcpp/minimax-h3", key: "takes", value: 1 }] });
    expect(res.status).toBe(200);
    const v = await res.json() as View & { described: string[] };
    expect(v.described).toEqual(["sdcpp/minimax-h3: takes = 1"]);
    expect(v.graph.nodes.find((n) => n.id === "video")?.settings[0]?.values["takes"]).toBe(1);
    const last = JSON.parse(messagesFor(db, id).at(-1)!.payload) as { kind: string; by: string };
    expect(last).toMatchObject({ kind: "recipe", by: "hand" });
    expect((await workingRecipe(db, id)).edited).toBe(true);
  });
  test("ops add up across messages", async () => {
    const id = on("base");
    await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "off", node: "music" }] });
    await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "tool", node: "tts", tools: ["mlx/kokoro"] }] });
    const { recipe } = await workingRecipe(db, id);
    expect(recipe.route["music"]).toEqual(["none"]);
    expect(recipe.route["tts"]).toEqual(["mlx/kokoro"]);
  });
  test("a refused op answers 400 with the reason and writes nothing", async () => {
    const id = on("mock");
    const before = messagesFor(db, id).length;
    const res = await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "wire", from: "tts", to: "render" }] });
    expect(res.status).toBe(400);
    expect((await res.json() as { error: string }).error).toMatch(/render takes compose/u);
    expect(messagesFor(db, id).length).toBe(before);
  });
  test("something that is not an op is refused", async () => {
    expect((await post(`/threads/${on("mock")}/recipe/ops`, { ops: [{ op: "explode" }] })).status).toBe(400);
  });
});

describe("saving and picking", () => {
  test("save writes recipes/<id>.yaml, which loads as a profile, and the thread stands on it", async () => {
    const id = on("mock");
    await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "unwire", from: "stt", to: "compose" }] });
    const res = await post(`/threads/${id}/recipe/save`, { id: "no-captions" });
    expect(res.status).toBe(201);
    const saved = await loadProfile(join(dir, "recipes", "no-captions.yaml"));
    expect(saved.id).toBe("no-captions");
    expect(saved.wires?.["compose"]).not.toContain("stt");
    expect((await app.request("/recipes")).json()).resolves.toMatchObject({ recipes: expect.arrayContaining(["no-captions", "mock"]) as unknown });
  });
  test("an existing recipe is not written over unless asked, and a profile's name never", async () => {
    const id = on("mock");
    await post(`/threads/${id}/recipe/save`, { id: "twice" });
    expect((await post(`/threads/${id}/recipe/save`, { id: "twice" })).status).toBe(409);
    expect((await post(`/threads/${id}/recipe/save`, { id: "twice", overwrite: true })).status).toBe(201);
    expect((await post(`/threads/${id}/recipe/save`, { id: "mock", overwrite: true })).status).toBe(400);
    expect((await post(`/threads/${id}/recipe/save`, { id: "../x" })).status).toBe(400);
  });
  test("picking another recipe starts from it, without the old ops", async () => {
    const id = on("base");
    await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "off", node: "music" }] });
    expect((await post(`/threads/${id}/recipe/base`, { id: "mock" })).status).toBe(200);
    const w = await workingRecipe(db, id);
    expect([w.base, w.ops.length]).toEqual(["mock", 0]);
    expect((await post(`/threads/${id}/recipe/base`, { id: "nope" })).status).toBe(400);
  });
});

test("a run keeps a copy of the recipe it ran", async () => {
  const id = on("mock");
  await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "unwire", from: "stt", to: "compose" }] });
  const profileId = snapshot((await workingRecipe(db, id)).recipe, join(dir, "recipes"));
  expect(profileId).toMatch(/^\.work\/[0-9a-f]{12}$/u);
  expect(existsSync(join(dir, "recipes", `${profileId}.yaml`))).toBe(true);
  expect(readFileSync(join(dir, "recipes", `${profileId}.yaml`), "utf8")).toContain("wires");
});

describe("a node of a run", () => {
  test("its outputs, with what made each and how long it took; no log and no prompts", async () => {
    await runPipeline({
      db, profile: await loadProfile("profiles/mock.yaml"), format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_t", workDir: join(dir, "run_t"), artifactsDir: join(dir, "art"), seed: 0, topic: "t", targetMinutes: 1,
    });
    const node = async (stage: string) => await (await app.request(`/runs/run_t/trace?stage=${stage}`)).json() as {
      stage: string; summary?: { providerId: string; planned: number }; inputs: Array<{ from: string; units: number }>;
      units: Array<{ unitId: string; providerId: string; durationMs: number; reused: boolean; paths: string[]; words: string[] }>;
    } & Record<string, unknown>;
    const tts = await node("tts");
    expect(tts.summary?.providerId).toBe("mock/tts");
    expect(tts.units.length).toBe(tts.summary!.planned);
    expect(tts.units[0]).toMatchObject({ providerId: "mock/tts", reused: false });
    expect(tts.inputs).toEqual([{ from: "beats", units: 1 }]);
    expect(tts["calls"]).toBeUndefined();
    expect(tts["notes"]).toBeUndefined();
    // A script's output is words to read, not a JSON blob.
    expect((await node("script")).units[0]!.words.join(" ").length).toBeGreaterThan(20);
    expect((await node("music")).units).toEqual([]);
  });
});

describe("a failed run, said plainly", () => {
  const fail = (runId: string, profileId: string, lines: object[]) => {
    putRun(db, { runId, projectId: "p", profileId, formatId: "demo", topic: "t", sources: "", targetMinutes: 1, seed: 0, fixtureDir: "", edits: "{}", animate: "hero", fromRun: "", fromNode: "", startedAt: new Date() });
    mkdirSync(join(dir, "runs", runId), { recursive: true });
    writeFileSync(join(dir, "runs", runId, "run.log"), lines.map((l) => `2026-12-27T08:00:00.000Z ${JSON.stringify(l)}`).join("\n"));
  };
  fail("run_f", "mock", [
    { kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "fixture" },
    { kind: "unit:error", stage: "script", unitId: "script-0000", error: "fixture script.txt unreadable: Error: ENOENT" },
    { kind: "run:end", status: "failed", outputs: [] },
  ]);

  test("GET /runs/:id/diagnosis: the node, one line, and the fix on offer", async () => {
    const d = await (await app.request("/runs/run_f/diagnosis")).json() as { node: string; says: string; fix?: { says: string } };
    expect(d.node).toBe("script");
    expect(d.says).toMatch(/reads a script from a file/u);
    expect(d.fix?.says).toBe("Let ollama/qwen write the script");
    expect((await app.request("/runs/run_t/diagnosis")).status).toBe(404);
  });
  test("read_node_log gives the chat what the page does not show", async () => {
    const r = await runTool(readNodeLog, { run: "run_t", node: "tts" }, { caller: "test", busy: () => false, budget: budgetOf(0), dbPath });
    if (!r.ok) throw new Error(r.detail);
    expect(r.value).toMatchObject({ node: "tts", tool: "mock/tts", units: { failed: 0 }, errors: [] });
  });
  test("fix it, said in the thread of the failed film, makes the offered change", async () => {
    const id = on("mock");
    appendMessage(db, { threadId: id, role: "studio", payload: JSON.stringify({ kind: "run", runId: "run_f" }) });
    const out = await fixReply(db, id, { recipesDir: join(dir, "recipes"), runsDir: join(dir, "runs") });
    expect(out?.body).toMatchObject({ kind: "recipe", described: ["script uses ollama/qwen"] });
    expect((await workingRecipe(db, id)).recipe.route["script"]).toEqual(["ollama/qwen"]);
  });
});

describe("POST /threads/:id/recipe/workflow (ADR 0049)", () => {
  const start = async (): Promise<string> => {
    const id = on("mock");
    await post(`/threads/${id}/recipe/ops`, { ops: [{ op: "tool", node: "video", tools: ["mock/video"] }] });
    return id;
  };
  test("a dropped clip workflow becomes a step after the card it was dropped on, named for its file", async () => {
    const id = await start();
    const res = await post(`/threads/${id}/recipe/workflow`, { path: "test/fixtures/comfy/post_api.json", after: "video" });
    expect(res.status).toBe(200);
    const v = await res.json() as View;
    expect(v.graph.nodes.find((n) => n.id === "workflow-1")).toMatchObject({ kind: "workflow", added: true, name: "post api", tools: ["comfy/pass"] });
    expect(v.graph.wires).toContainEqual({ from: "video", to: "workflow-1", optional: false });
  });
  test("where it does not fit, the refusal is in words and nothing is kept", async () => {
    const id = await start();
    const res = await post(`/threads/${id}/recipe/workflow`, { path: "test/fixtures/comfy/post_api.json", after: "image" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "this workflow needs a clip, and image gives a picture" });
    expect((await workingRecipe(db, id, join(dir, "recipes"))).recipe.nodes).toBeUndefined();
  });
  test("a path outside the repo is not read", async () => {
    const res = await post(`/threads/${await start()}/recipe/workflow`, { path: "/etc/passwd.json", after: "video" });
    expect(res.status).toBe(400);
  });
});
