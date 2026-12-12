import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { putToolCall, toolCallsFor } from "@core/tool-log.ts";
import { turns } from "@api/turns-route.ts";
import { z } from "zod";
import { budgetOf, defineTool, erase } from "@core/tool.ts";
import { direct, type Answer } from "@core/agent-run.ts";
import { begin, emit, get } from "@api/director-turns.ts";
import { recorder } from "@api/turn-events.ts";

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

/**
 * The same turn, live and reloaded (plan 07 S10).
 *
 * A turn is watched over SSE while it runs and read back from `tool_calls` after.
 * If the two disagree, a reload shows a different history from the one the person
 * watched — so the stream is only allowed to say what the rows will say.
 */
describe("GET /api/turns/:id/events", () => {
  const act = defineTool({
    meta: { name: "act", mutates: true, costs: "ms", local: true, summary: "Stages." },
    input: z.strictObject({ n: z.number(), run: z.string() }),
    output: z.strictObject({ staged: z.number() }),
    run: ({ n }) => ({ staged: n }),
  });
  const render = defineTool({
    meta: { name: "render", mutates: true, costs: "ms", local: true, summary: "Renders." },
    input: z.strictObject({ run: z.string() }),
    output: z.strictObject({ runId: z.string() }),
    run: () => ({ runId: "run_new" }),
  });

  const sse = async (res: Response): Promise<unknown[]> =>
    (await res.text()).split("\n")
      .filter((l) => l.startsWith("data: ") && l.length > 6)
      .map((l) => JSON.parse(l.slice(6)) as unknown);

  test("events replayed from rows equal the events that were streamed", async () => {
    const turnId = "turn_stream";
    begin(turnId, "editor");
    const rec = recorder(db, turnId, "editor");
    const answers: Answer[] = [
      { tool: "act", args: { n: "two" }, why: "the middle drags" },
      { tool: "act", args: { n: 2 }, why: "n must be a number" },
    ];
    let i = 0;
    const out = await direct({
      request: "x", system: "", tools: [erase(act), erase(render)],
      model: () => Promise.resolve(answers[i++] as Answer),
      ctx: { caller: "editor", busy: () => false, budget: budgetOf(1), onCall: rec.onCall },
      onStart: rec.onStart, turnId, inject: { run: "run_a" },
    });
    rec.close({ kind: "staged", described: ["two"], turnId });
    expect(out.kind).toBe("acted");

    const streamed = await sse(await app.request(`/${turnId}/events`));
    // Push it out of memory, as a server restart or 64 newer turns would.
    for (let k = 0; k < 64; k++) begin(`turn_filler_${k}`, "editor");
    const replayed = await sse(await app.request(`/${turnId}/events`));

    expect(streamed.map((e) => (e as { type: string }).type)).toEqual([
      "RUN_STARTED",
      "REASONING_MESSAGE_CONTENT", "TOOL_CALL_START", "TOOL_CALL_ARGS", "TOOL_CALL_END", "TOOL_CALL_RESULT",
      "REASONING_MESSAGE_CONTENT", "TOOL_CALL_START", "TOOL_CALL_ARGS", "TOOL_CALL_END", "TOOL_CALL_RESULT",
      "RUN_FINISHED",
    ]);
    expect(replayed).toEqual(streamed);
  });

  test("every row is an event: the refusal carries its code, the why is on the row", async () => {
    const events = await sse(await app.request("/turn_stream/events")) as Array<Record<string, unknown>>;
    const results = events.filter((e) => e["type"] === "TOOL_CALL_RESULT");
    expect(results.map((r) => [r["ok"], r["code"]])).toEqual([[false, "bad-input"], [true, undefined]]);
    expect(toolCallsFor(db, "turn_stream").map((c) => c.why))
      .toEqual(["the middle drags", "n must be a number", undefined]);
  });

  test("a call that starts a run embeds that run, not the run it was pointed at", async () => {
    const turnId = "turn_render";
    begin(turnId, "editor");
    const rec = recorder(db, turnId, "editor");
    await direct({
      request: "x", system: "", tools: [erase(render)],
      model: () => Promise.resolve({ tool: "render", args: {} }),
      ctx: { caller: "editor", busy: () => false, budget: budgetOf(1), onCall: rec.onCall },
      onStart: rec.onStart, turnId, inject: { run: "run_a" },
    });
    rec.close({ kind: "staged", turnId });
    const events = await sse(await app.request(`/${turnId}/events`)) as Array<Record<string, unknown>>;
    expect(events.filter((e) => e["type"] === "CUSTOM"))
      .toEqual([{ type: "CUSTOM", name: "run", value: { runId: "run_new" } }]);
  });

  test("a watcher who joins mid-turn gets what happened, then what happens next", async () => {
    const turnId = "turn_live";
    begin(turnId, "editor");
    const rec = recorder(db, turnId, "editor");
    rec.onStart({ tool: "act", args: { n: 1 }, why: "first" });
    const reading = Promise.resolve(app.request(`/${turnId}/events`)).then(sse);
    await Bun.sleep(5);
    rec.onCall({ tool: "act", caller: "editor", args: { n: 1 }, ok: true, result: { staged: 1 }, durationMs: 1, why: "first" });
    rec.close({ kind: "staged", turnId });
    const events = await reading as Array<{ type: string }>;
    expect(events.map((e) => e.type)).toEqual([
      "RUN_STARTED", "REASONING_MESSAGE_CONTENT", "TOOL_CALL_START", "TOOL_CALL_ARGS",
      "TOOL_CALL_END", "TOOL_CALL_RESULT", "RUN_FINISHED",
    ]);
  });

  test("an event for a turn nobody started is dropped, not a turn invented", () => {
    emit("turn_never", { type: "RUN_STARTED", runId: "turn_never" });
    expect(get("turn_never")).toBeUndefined();
  });

  test("a turn nobody made is 404 here too", async () => {
    expect((await app.request("/turn_missing/events")).status).toBe(404);
  });
});
