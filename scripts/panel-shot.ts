#!/usr/bin/env bun
/**
 * A picture of the workflow panel on a mock film (ADR 0049: every milestone is shown, not described).
 *
 *   AVS_PORT=4399 bun run src/api/index.ts &          # this checkout's server, built UI in public/
 *   [PLUS=<card>] bun run scripts/panel-shot.ts out/panel.png [card] ["op words" ...]
 *
 * It makes a thread on the `mock` recipe, folds the ops (default: two Finish passes), runs a
 * mock film from it, opens the thread in Chrome with the panel open on `card`, and saves the picture.
 */
import { chromium } from "playwright-core";
import { parseOp } from "@cli/recipe-command.ts";
import { createDb } from "@core/db/client.ts";
import { snapshot, workingRecipe } from "@core/thread-recipe.ts";
import { appendMessage } from "@core/thread-store.ts";
import { MANIFEST } from "@core/tool.ts";

const [out = "out/panel.png", card = "finish-2", ...words] = process.argv.slice(2);
const base = `http://127.0.0.1:${process.env["AVS_PORT"] ?? 4321}`;
const post = async (path: string, body: unknown): Promise<Record<string, unknown>> => {
  const res = await fetch(`${base}/api${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const said = await res.json() as Record<string, unknown>;
  if (!res.ok) throw new Error(`${path}: ${String(said["error"])}`);
  return said;
};

const ops = (words.length > 0 ? words : ["tool video mock/video", "tool finish mock/finish", "add-node like=finish", "set mock/finish scale=4 finish-2"]).map((w) => parseOp(w.split(/\s+/u)));
const thread = String((await post("/threads", {}))["id"]);
await post(`/threads/${thread}/recipe/base`, { id: "mock" });
for (const op of ops) await post(`/threads/${thread}/recipe/ops`, { ops: [op] });

const db = createDb(MANIFEST);
const profile = snapshot((await workingRecipe(db, thread)).recipe);
const runId = String((await post("/runs", { profile, format: "demo", fixtures: "fixtures/demo", minutes: 1, project: "panel-shot" }))["runId"]);
appendMessage(db, { threadId: thread, role: "studio", payload: JSON.stringify({ kind: "run", runId, topic: "A mock film" }) });
for (let i = 0; i < 120; i++) {
  const run = await (await fetch(`${base}/api/runs/${runId}`)).json() as { status?: string };
  if (run.status === "done" || run.status === "failed") break;
  await Bun.sleep(500);
}

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1500, height: 1500 } });
await page.goto(`${base}/#/t/${thread}`);
const panel = page.getByRole("list", { name: "steps" });
if (!(await panel.isVisible().catch(() => false))) await page.getByRole("button", { name: "Workflow" }).first().click();
await panel.waitFor();
if (card !== "-") await page.locator(`[data-step="${card}"]`).click();
// PLUS=<card>: the + under that card, pressed, so what it offers is in the picture.
const plus = process.env["PLUS"];
if (plus !== undefined) await page.locator(`li:has([data-step="${plus}"]) button[aria-label^="Add a step after"]`).click();
await page.waitForTimeout(800);
await page.screenshot({ path: out });
await browser.close();
console.log(`${out}  thread ${base}/#/t/${thread}  run ${runId}`);
