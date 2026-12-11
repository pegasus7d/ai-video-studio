import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putToolCall } from "@core/tool-log.ts";
import { turns } from "@api/turns-route.ts";

/**
 * Reading a director's turn from the browser.
 *
 * The staged card says WHAT was proposed. This says how it got there — what it read,
 * what it was refused, how long each step took. Without it, a person's only options
 * when an edit looks wrong are to accept it or to distrust the whole feature, and
 * "distrust the whole feature" is what people actually do.
 */
const dbPath = join(mkdtempSync(join(tmpdir(), "turns-route-")), "m.db");
const db = createDb(dbPath);
const app = turns({ dbPath });

for (const [seq, c] of [
  { tool: "check_film", ok: true, result: { counts: { P1: 2 } }, durationMs: 12 },
  { tool: "propose_edit", ok: false, code: "bad-input", detail: "ops: too small", durationMs: 3 },
  { tool: "propose_edit", ok: true, result: { nodes: [{ id: "n1" }] }, durationMs: 5 },
].entries()) {
  putToolCall(db, { turnId: "turn_a", seq, caller: "editor", args: { run: "r" }, ...c });
}

describe("GET /api/turns/:id", () => {
  test("every call of that turn, in order", async () => {
    const res = await app.request("/turn_a");
    expect(res.status).toBe(200);
    const body = await res.json() as { calls: Array<{ tool: string }> };
    expect(body.calls.map((c) => c.tool))
      .toEqual(["check_film", "propose_edit", "propose_edit"]);
  });

  test("the refusal is there with its reason — the half worth reading", async () => {
    const body = await (await app.request("/turn_a")).json() as
      { calls: Array<{ ok: boolean; code?: string; detail?: string }> };
    const refused = body.calls.find((c) => !c.ok);
    expect(refused?.code).toBe("bad-input");
    expect(refused?.detail).toContain("too small");
  });

  test("a summary a person can read at a glance, without counting rows", async () => {
    const body = await (await app.request("/turn_a")).json() as
      { summary: { calls: number; refused: number; durationMs: number; caller: string } };
    expect(body.summary.calls).toBe(3);
    expect(body.summary.refused).toBe(1);
    expect(body.summary.durationMs).toBe(20);
    expect(body.summary.caller).toBe("editor");
  });

  test("a turn nobody made is 404, not an empty list that looks like silence", async () => {
    // An empty list reads as "the director did nothing", which is a different and
    // much more alarming claim than "that turn is not here".
    expect((await app.request("/turn_missing")).status).toBe(404);
  });
});
