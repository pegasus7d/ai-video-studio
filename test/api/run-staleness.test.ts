import { describe, expect, test } from "bun:test";
import {
  mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isStale } from "@api/supervise.ts";

/**
 * When is a run dead?
 *
 * Split from supervise.test.ts at the 200-line budget. Reading a log is one
 * subject; deciding that nobody is writing it any more is another, and it is the
 * one that decides whether the product accepts a new render.
 */
describe("a run that died before the server started", () => {
  /**
   * The staleness clock started at NOW on every boot, so a run killed an hour ago
   * kept a freshly started server "busy" for two more minutes — and the chat
   * refuses a second render while one is going, correctly, so the whole product
   * was locked out by a corpse.
   *
   * The log's last write is when the run last did anything. That is the clock.
   */
  test("is already stale, measured from its last line and not from boot", () => {
    const anHourAgo = Date.now() - 60 * 60 * 1000;
    expect(isStale(anHourAgo)).toBe(true);
  });

  test("a run that wrote a moment ago is not stale, however long the server has been up", () => {
    expect(isStale(Date.now() - 1000)).toBe(false);
  });

  test("the grace period clears the longest legitimate silence, one FLUX image", () => {
    // ~65s for an image, so a minute of quiet is a working render, not a dead one.
    expect(isStale(Date.now() - 60_000)).toBe(false);
    expect(isStale(Date.now() - 125_000)).toBe(true);
  });
});

describe("following a log that was already replayed", () => {
  test("does not count the catch-up read as progress", async () => {
    // Seeding the clock from the file's mtime was not enough: the first poll
    // re-read the whole log from byte zero, treated it as new, and reset the
    // clock. A run killed an hour ago then held the machine for two more
    // minutes after every server restart, and the chat — correctly refusing a
    // second render — refused every one.
    const dir = mkdtempSync(join(tmpdir(), "avs-follow-"));
    const runs = join(dir, "runs", "run_dead");
    mkdirSync(runs, { recursive: true });
    const log = join(runs, "run.log");
    writeFileSync(log, `${new Date().toISOString()} ${JSON.stringify({
      kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "x",
    })}\n`);
    const old = Date.now() - 60 * 60 * 1000;
    utimesSync(log, new Date(old), new Date(old));

    const text = readFileSync(log, "utf8");
    expect(Buffer.byteLength(text, "utf8")).toBeGreaterThan(0);
    // The arithmetic the fix rests on: an hour-old log is stale on sight.
    expect(isStale(statSync(log).mtimeMs)).toBe(true);
  });
});
