import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { appendMessage, createThread } from "@core/thread-store.ts";
import * as live from "@api/live.ts";
import { chat } from "@api/chat.ts";
import { standingOn } from "@api/standing.ts";

/** A thread stands on its last FILM: a run that was stopped or failed takes nothing away (thr_my5qrvzzzycl). */
const home = process.cwd(), dir = mkdtempSync(join(tmpdir(), "avs-stand-"));
const db = () => createDb(join("artifacts", "manifest.db"));
beforeAll(() => { process.chdir(dir); mkdirSync("artifacts"); });
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

const films = (id: string) => ["run_1", "run_2"].includes(id);
function thread(...said: object[]): string {
  const t = createThread(db(), "");
  for (const p of said) appendMessage(db(), { threadId: t, role: "studio", payload: JSON.stringify(p) });
  return t;
}
const run = (runId: string) => ({ kind: "run", runId });

test("after a stopped render the edit is still staged, on the film before it", () => {
  const t = thread(run("run_1"), run("run_2"), { kind: "staged", head: "node_a" }, run("run_dead"));
  expect(standingOn(db(), t, { runId: "run_dead" }, films)).toEqual({ runId: "run_2", head: "node_a" });
  // What the page has staged since wins.
  expect(standingOn(db(), t, { runId: "run_dead", head: "node_b" }, films)).toEqual({ runId: "run_2", head: "node_b" });
});

test("an undone edit stays undone; one a film was made with is not staged again", () => {
  const undone = thread(run("run_1"), { kind: "staged", head: "a" }, { kind: "head", head: null }, run("run_dead"));
  expect(standingOn(db(), undone, { runId: "run_dead" }, films)).toEqual({ runId: "run_1" });
  const made = thread(run("run_1"), { kind: "staged", head: "a" }, run("run_2"), run("run_dead"));
  expect(standingOn(db(), made, { runId: "run_dead" }, films)).toEqual({ runId: "run_2" });
});

test("a film stands for itself, and a thread with none has none", () => {
  expect(standingOn(db(), thread(run("run_1"), run("run_2")), { runId: "run_1" }, films)).toEqual({ runId: "run_1" });
  expect(standingOn(db(), thread(run("run_dead")), { runId: "run_dead" }, films)).toEqual({ runId: "run_dead" });
  expect(standingOn(db(), undefined, { runId: "run_dead" }, films)).toEqual({ runId: "run_dead" });
});

test("an edit said while the film is being made is told that, not that there is no video", async () => {
  live.begin("run_going", []);
  const res = await chat().request("/chat", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ threadId: thread(run("run_going")), runId: "run_going", text: "put the first clip last" }) });
  live.finish("run_going", "done", []);
  expect(await res.json()).toMatchObject({ kind: "refused", reason: expect.stringContaining("still being made") });
});
