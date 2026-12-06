import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import {
  adoptRun, appendMessage, createThread, deleteThread, listThreads, messagesFor,
  renameThread,
} from "@core/thread-store.ts";

/**
 * Removing and renaming a conversation — the two things every chat app lets you do
 * to the rail, and the two this one did not.
 *
 * Delete is a TOMBSTONE, not a DROP. The rail adopts any run it can see into a
 * thread so nothing the machine made is invisible, and adoption decides a run is
 * already spoken for by finding a message that names it. Hard-deleting the messages
 * would therefore make a deleted conversation reappear on the very next poll —
 * the rail refreshes every few seconds. Marking the thread dead and keeping its
 * messages is what makes delete stick.
 */
const freshDb = (): ReturnType<typeof createDb> =>
  createDb(join(mkdtempSync(join(tmpdir(), "avs-del-")), "m.db"));

const spoken = (db: ReturnType<typeof createDb>, title: string): string => {
  const id = createThread(db, title);
  appendMessage(db, { threadId: id, role: "you", payload: "{}" });
  return id;
};

describe("deleteThread", () => {
  test("a deleted conversation leaves the rail", () => {
    const db = freshDb();
    const id = spoken(db, "the Antikythera mechanism");
    deleteThread(db, id);
    expect(listThreads(db)).toHaveLength(0);
  });

  test("and takes nothing else with it", () => {
    const db = freshDb();
    const gone = spoken(db, "gone");
    spoken(db, "kept");
    deleteThread(db, gone);
    expect(listThreads(db).map((t) => t.title)).toEqual(["kept"]);
  });

  test("a run whose conversation was deleted is not adopted all over again", () => {
    // The rail polls. Without the tombstone the deleted thread would come back
    // within seconds, under a new id, and deleting would look broken.
    const db = freshDb();
    const id = adoptRun(db, "run_abc", "the Antikythera mechanism");
    deleteThread(db, id);
    expect(adoptRun(db, "run_abc", "the Antikythera mechanism")).toBe(id);
    expect(listThreads(db)).toHaveLength(0);
  });

  test("deleting twice is not an error", () => {
    const db = freshDb();
    const id = spoken(db, "t");
    deleteThread(db, id);
    deleteThread(db, id);
    expect(listThreads(db)).toHaveLength(0);
  });

  test("deleting a thread that never existed is not an error either", () => {
    const db = freshDb();
    expect(() => deleteThread(db, "thr_nope")).not.toThrow();
  });

  test("the messages are still readable, because they are the tombstone", () => {
    const db = freshDb();
    const id = adoptRun(db, "run_abc", "x");
    deleteThread(db, id);
    expect(messagesFor(db, id)).toHaveLength(2);
  });
});

describe("renameThread", () => {
  test("a person can overrule the title the machine chose", () => {
    const db = freshDb();
    const id = spoken(db, "make a video about the Antikythera mechanism and");
    renameThread(db, id, "Antikythera");
    expect(listThreads(db)[0]?.title).toBe("Antikythera");
  });

  test("a blank title is refused — an unnamed row in the rail is not a rename", () => {
    const db = freshDb();
    const id = spoken(db, "Antikythera");
    renameThread(db, id, "   ");
    expect(listThreads(db)[0]?.title).toBe("Antikythera");
  });

  test("surrounding space is trimmed, because nobody meant to type it", () => {
    const db = freshDb();
    const id = spoken(db, "x");
    renameThread(db, id, "  Antikythera  ");
    expect(listThreads(db)[0]?.title).toBe("Antikythera");
  });
});
