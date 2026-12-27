import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { editNodesFor } from "@core/edit-store.ts";
import { doCaptions } from "@api/chat-actions.ts";
import { contextFor } from "@api/tool-context.ts";
import type { SpawnOptions } from "@api/spawn-run.ts";
import { editsBefore } from "@api/submit-edit.ts";
import { pathToNode } from "@api/edit-graph.ts";
import generate from "@tools/generate.ts";

const home = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "avs-captions-"));
beforeAll(() => { process.chdir(dir); mkdirSync("artifacts", { recursive: true }); });
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

test("“add captions” renders the film again at once, with that one change", async () => {
  const asked: Array<{ run: string; node?: string | undefined }> = [];
  const ctx = { ...contextFor({ caller: "chat", submitWith: async (run, _edits, node) => { asked.push({ run, node }); return { status: 202, body: { runId: "run_b" } }; } }), busy: () => false };
  const out = await doCaptions({ runId: "run_a", show: "on", said: "add captions" }, ctx);
  expect(out).toMatchObject({ status: 202, body: { kind: "run", runId: "run_b" } });
  expect(asked[0]!.run).toBe("run_a");
  const db = createDb(join("artifacts", "manifest.db"));
  expect(editsBefore(db, "run_a", ...pathToNode(editNodesFor(db, "run_a"), asked[0]!.node!))).toMatchObject({ showCaptions: "on", shots: {} });
});

test("a new film asked for with captions starts with them on; one that is not says nothing", async () => {
  const started: SpawnOptions[] = [];
  const ctx = contextFor({ caller: "chat", budget: 2, spawnWith: (o) => { started.push(o); } });
  await generate.run({ topic: "Voyager 1", animated: false, captions: "on" }, ctx);
  await generate.run({ topic: "Voyager 1", animated: false }, ctx);
  expect(started[0]!.edits?.showCaptions).toBe("on");
  expect(started[1]!.edits).toBeUndefined();
});
