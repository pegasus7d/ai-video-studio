import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { adoptRun, appendMessage, createThread, listThreads, messagesFor } from "@core/thread-store.ts";

/**
 * Making every run reachable from the rail.
 *
 * Split from threads.test.ts when it passed the 200-line cap: adopting a run into
 * a conversation is a different subject from storing one.
 */
const freshDb = (): ReturnType<typeof createDb> =>
  createDb(join(mkdtempSync(join(tmpdir(), "avs-adopt-")), "m.db"));

describe("runs that were never part of a conversation", () => {
  /**
   * The rail lists threads, so a run started before threads existed — or from the
   * CLI, which knows nothing about them — was invisible. "I cannot see this one in
   * history" is the correct complaint: the machine had made it and the product
   * could not show it.
   *
   * adoptRun gives such a run a thread of its own, so everything this machine has
   * made is reachable from one place.
   */
  test("adopting a run creates a thread titled with its topic", () => {
    const db = freshDb();
    const id = adoptRun(db, "run_abc", "the Antikythera mechanism");
    expect(listThreads(db)[0]?.id).toBe(id);
    expect(listThreads(db)[0]?.title).toBe("the Antikythera mechanism");
  });

  test("the thread opens on that run, so its card is there to see", () => {
    const db = freshDb();
    const id = adoptRun(db, "run_abc", "x");
    // Second, not first: the question the run answers comes above it.
    const msgs = messagesFor(db, id);
    expect(JSON.parse(msgs[1]!.payload)).toEqual({ kind: "run", runId: "run_abc" });
  });

  test("adopting the same run twice does not make a second thread", () => {
    // The rail refreshes every few seconds; this must be idempotent or it would
    // breed a thread per poll.
    const db = freshDb();
    const a = adoptRun(db, "run_abc", "x");
    const b = adoptRun(db, "run_abc", "x");
    expect(b).toBe(a);
    expect(listThreads(db)).toHaveLength(1);
  });

  test("a run with no topic still gets a thread, titled by its id", () => {
    const db = freshDb();
    adoptRun(db, "run_xyz", "");
    expect(listThreads(db)[0]?.title).toBe("run_xyz");
  });

  test("a run already talked about is left alone", () => {
    const db = freshDb();
    const existing = createThread(db, "mine");
    appendMessage(db, {
      threadId: existing, role: "studio",
      payload: JSON.stringify({ kind: "run", runId: "run_abc" }),
    });
    expect(adoptRun(db, "run_abc", "x")).toBe(existing);
    expect(listThreads(db)).toHaveLength(1);
  });
});

describe("threads nobody said anything in", () => {
  test("are not listed — an empty row in the rail is clutter, not history", () => {
    // Opening the page creates a thread before the first word is typed, so a
    // person who looks and leaves would otherwise litter their own history.
    const db = freshDb();
    createThread(db, "");
    const used = createThread(db, "");
    appendMessage(db, { threadId: used, role: "you", payload: "{}" });
    expect(listThreads(db).map((t) => t.id)).toEqual([used]);
  });

  test("a titled but silent thread is still hidden, because the title is a guess", () => {
    const db = freshDb();
    createThread(db, "something");
    expect(listThreads(db)).toHaveLength(0);
  });
});

describe("an adopted run reads as a conversation", () => {
  /**
   * Adopting produced the answer with no question: the page opened on a frames
   * grid and a run card with nothing above them saying what had been asked. A
   * conversation that starts mid-answer is not one.
   */
  test("the question comes first, in the person's own words", () => {
    const db = freshDb();
    const id = adoptRun(db, "run_abc", "the Antikythera mechanism");
    const [first] = messagesFor(db, id);
    expect(first?.role).toBe("you");
    expect(JSON.parse(first!.payload)).toEqual({ text: "make a video about the Antikythera mechanism" });
  });

  test("and the run card answers it", () => {
    const db = freshDb();
    const id = adoptRun(db, "run_abc", "x");
    const msgs = messagesFor(db, id);
    expect(msgs).toHaveLength(2);
    expect(msgs[1]?.role).toBe("studio");
  });

  test("a run with no topic says so rather than inventing a question", () => {
    // Pretending someone asked something they did not is worse than a bare card.
    const db = freshDb();
    const id = adoptRun(db, "run_xyz", "");
    const [first] = messagesFor(db, id);
    expect(JSON.parse(first!.payload)).toEqual({ text: "run_xyz" });
  });
});
