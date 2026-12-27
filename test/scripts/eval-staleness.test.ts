import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readResult, staleness, writeResult } from "@scripts/eval-record.ts";

/**
 * A pack whose instruction changed and whose number nobody re-read.
 *
 * Tonight I edited the shot-designer's instruction because a film about a Roman
 * aqueduct came out full of hard hats. `meta.version` was bumped, so the artifacts
 * are correctly stale — and nothing anywhere said "you changed what this agent is
 * told; the last measurement is about the old wording".
 *
 * A pack hash reaching `artifactId` without a number beside it is the shape of
 * change that looks finished and is not.
 */
const root = (): string => mkdtempSync(join(tmpdir(), "evalrec-"));

describe("recording a result", () => {
  test("what was measured comes back, with the hash it was measured against", () => {
    const dir = root();
    writeResult(dir, "editor", { packHash: "abc123", score: "16/20", ran: "2026-12-12" });
    const r = readResult(dir, "editor");
    expect(r?.packHash).toBe("abc123");
    expect(r?.score).toBe("16/20");
  });

  test("a pack nobody measured reads as undefined, not as zero", () => {
    expect(readResult(root(), "editor")).toBeUndefined();
  });
});

describe("whether a number still describes the pack", () => {
  const dir = root();
  writeResult(dir, "editor", { packHash: "abc123", score: "16/20", ran: "2026-12-12" });

  test("the same hash is fresh", () => {
    expect(staleness(dir, "editor", "abc123")).toBeUndefined();
  });

  test("a changed hash is stale, and the message says how to fix it", () => {
    const why = staleness(dir, "editor", "def456");
    expect(why).toContain("editor");
    expect(why).toContain("bun run eval");
  });

  test("the same words on another model are stale: the number was that model's", () => {
    const d = root();
    writeResult(d, "editor", { packHash: "abc123", score: "16/20", ran: "2026-12-12", model: "small:7b" });
    expect(staleness(d, "editor", "abc123", { model: "small:7b" })).toBeUndefined();
    expect(staleness(d, "editor", "abc123", { model: "large" })).toContain("small:7b");
  });

  test("no result at all is stale too, but says something different", () => {
    // "Never measured" and "measured, then changed" are different problems and a
    // single message for both would send someone looking for a file that is absent.
    const why = staleness(root(), "editor", "abc123");
    expect(why).toContain("never");
  });

  test("a pack with no eval expected is not stale — the check must not demand one", () => {
    // `director` is read by a host agent and has no local corpus. Demanding a number
    // for it would mean inventing one, and an invented number is worse than none.
    expect(staleness(root(), "director", "abc", { expected: false })).toBeUndefined();
  });
});

describe("what the record is for", () => {
  test("it keeps the date, so a number nobody has re-read in months is visible", () => {
    const dir = root();
    writeResult(dir, "editor", { packHash: "h", score: "16/20", ran: "2026-01-01" });
    expect(readResult(dir, "editor")?.ran).toBe("2026-01-01");
  });

  test("the file is human-readable, because a person reviews this in a diff", () => {
    const dir = root();
    writeResult(dir, "editor", { packHash: "h", score: "16/20", ran: "2026-12-12" });
    const raw = Bun.file(join(dir, "editor", "eval", "latest.json"));
    expect(raw.size).toBeGreaterThan(0);
  });
});
