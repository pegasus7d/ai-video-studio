import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { appendMessage, createThread } from "@core/thread-store.ts";
import { threads } from "@api/threads.ts";
import type { ChatFacts } from "@api/chat-debug.ts";

/** GET /threads/:id/debug — the facts `avs chat --json` prints, for the UI or an agent. */
const home = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "avs-chatdbg-route-"));
afterAll(() => { process.chdir(home); rmSync(dir, { recursive: true, force: true }); });

test("a thread's debug facts, and 404 for one that does not exist", async () => {
  process.chdir(dir);
  mkdirSync("artifacts", { recursive: true });
  const db = createDb(join("artifacts", "manifest.db"));
  const id = createThread(db, "t");
  appendMessage(db, { threadId: id, role: "you", payload: JSON.stringify({ text: "hi", attachments: [{ name: "x.png" }] }) });

  const res = await threads().request(`/threads/${id}/debug`);
  expect(res.status).toBe(200);
  const facts = (await res.json()) as ChatFacts;
  expect(facts.chat.id).toBe(id);
  expect(facts.problems.some((p) => p.includes("x.png"))).toBe(true);

  // The same report `avs chat` prints, for the UI's "Debug this chat" — readable in a tab.
  const text = await threads().request(`/threads/${id}/debug?format=text`);
  expect(text.status).toBe(200);
  expect(String(text.headers.get("content-type"))).toContain("text/plain");
  const body = await text.text();
  expect(body).toContain(id);
  expect(body).toContain("problems:");

  expect((await threads().request("/threads/thr_none/debug")).status).toBe(404);
});
