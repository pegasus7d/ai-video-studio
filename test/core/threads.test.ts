import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import {
  appendMessage, createThread, listThreads, messagesFor, renameThread, touchThread,
} from "@core/thread-store.ts";

/**
 * A conversation owns many messages and many runs.
 *
 * The rail listed RUNS, which is the wrong unit: one conversation spans a generate,
 * several edits and several renders. And localStorage gave one conversation per
 * browser, which is not history.
 *
 * A message stores a REFERENCE, never a copy of pipeline state — the same rule the
 * chat already follows in memory. So replaying a thread rebuilds the real state from
 * the manifest, and a message can never go stale against it.
 */
const freshDb = (): ReturnType<typeof createDb> =>
  createDb(join(mkdtempSync(join(tmpdir(), "avs-thread-")), "m.db"));

describe("createThread", () => {
  test("returns an id, and the thread is listed once something is said in it", () => {
    const db = freshDb();
    const id = createThread(db, "The Antikythera mechanism");
    appendMessage(db, { threadId: id, role: "you", payload: "{}" });
    expect(listThreads(db).map((t) => t.id)).toEqual([id]);
  });

  test("keeps the title, which is what a person recognises", () => {
    const db = freshDb();
    const id = createThread(db, "The Antikythera mechanism");
    appendMessage(db, { threadId: id, role: "you", payload: "{}" });
    expect(listThreads(db)[0]?.title).toBe("The Antikythera mechanism");
  });

  test("newest first, so the rail reads the way people expect", () => {
    const db = freshDb();
    const older = createThread(db, "older");
    appendMessage(db, { threadId: older, role: "you", payload: "{}" });
    touchThread(db, older, new Date(1000));
    const newer = createThread(db, "newer");
    appendMessage(db, { threadId: newer, role: "you", payload: "{}" });
    touchThread(db, newer, new Date(9000));
    expect(listThreads(db).map((t) => t.title)).toEqual(["newer", "older"]);
  });
});

describe("messages", () => {
  test("append in order and read back in order", () => {
    const db = freshDb();
    const id = createThread(db, "t");
    appendMessage(db, { threadId: id, role: "you", payload: JSON.stringify({ text: "one" }) });
    appendMessage(db, { threadId: id, role: "studio", payload: JSON.stringify({ kind: "ignored" }) });
    appendMessage(db, { threadId: id, role: "you", payload: JSON.stringify({ text: "two" }) });
    expect(messagesFor(db, id).map((m) => m.role)).toEqual(["you", "studio", "you"]);
  });

  test("seq is explicit, because two messages can land in the same millisecond", () => {
    // The exact bug that made a stage_runs test flaky earlier: ordering by a
    // timestamp alone ties, and a tie is a conversation out of order.
    const db = freshDb();
    const id = createThread(db, "t");
    for (const text of ["a", "b", "c"]) {
      appendMessage(db, { threadId: id, role: "you", payload: JSON.stringify({ text }) });
    }
    expect(messagesFor(db, id).map((m) => m.seq)).toEqual([0, 1, 2]);
  });

  test("one thread's messages are not another's", () => {
    const db = freshDb();
    const a = createThread(db, "a");
    const b = createThread(db, "b");
    appendMessage(db, { threadId: a, role: "you", payload: "{}" });
    expect(messagesFor(db, b)).toHaveLength(0);
  });

  test("a payload round-trips exactly, because it holds references we must not mangle", () => {
    const db = freshDb();
    const id = createThread(db, "t");
    const reply = { kind: "staged", nodes: [{ id: "n1" }], head: "n1" };
    appendMessage(db, { threadId: id, role: "studio", payload: JSON.stringify(reply) });
    expect(JSON.parse(messagesFor(db, id)[0]!.payload)).toEqual(reply);
  });
});

describe("renameThread", () => {
  test("a thread starts untitled and is named by its first real topic", () => {
    // "New video" in the rail forever is useless; the first thing you ask for is
    // the best title anyone will write.
    const db = freshDb();
    const id = createThread(db, "");
    appendMessage(db, { threadId: id, role: "you", payload: "{}" });
    renameThread(db, id, "the fall of Constantinople");
    expect(listThreads(db)[0]?.title).toBe("the fall of Constantinople");
  });
});
