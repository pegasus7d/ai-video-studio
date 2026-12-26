import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { uploads } from "@core/db/uploads-schema.ts";
import { appendMessage, createThread, deleteThread } from "@core/thread-store.ts";
import { putRun } from "@core/manifest.ts";
import { putToolCall } from "@core/tool-log.ts";
import { gatherChat } from "@api/chat-debug.ts";

/**
 * The chat debugger's facts: one thread, every turn, every run it started, and what
 * is wrong. Seeded in-memory db plus a runs dir with real run.log lines, because the
 * run view is the one the API's GET /api/runs/:id folds from that log.
 */
const STAGES = ["script", "image", "render"];
const say = (db: Db, threadId: string, role: string, payload: unknown): void => {
  appendMessage(db, { threadId, role, payload: JSON.stringify(payload) });
};
const log = (root: string, runId: string, lines: unknown[]): void => {
  mkdirSync(join(root, runId), { recursive: true });
  writeFileSync(join(root, runId, "run.log"),
    lines.map((l) => `2026-12-12T18:00:00.000Z ${JSON.stringify(l)}`).join("\n") + "\n");
};

function seeded(): { db: Db; id: string; runsRoot: string } {
  const db = createDb(":memory:");
  const runsRoot = mkdtempSync(join(tmpdir(), "avs-chatdbg-"));
  const id = createThread(db, "rockets");
  db.insert(uploads).values({
    threadId: id, name: "mine.png", kind: "image", bytes: 2, path: `${id}/images/mine.png`,
    createdAt: new Date(), consumedAt: null,
  }).run();
  say(db, id, "you", { text: "make a short about rockets", attachments: [{ name: "mine.png" }, { name: "theirs.png" }] });
  say(db, id, "studio", { kind: "run", runId: "run_a", topic: "rockets", shape: "9:16 vertical", animate: "all" });
  say(db, id, "you", { text: "make another" });
  say(db, id, "studio", { kind: "refused", reason: "A render is already going" });
  putRun(db, {
    runId: "run_a", projectId: "p", profileId: "fast-animated", formatId: "short", topic: "rockets",
    targetMinutes: 1, seed: 0, startedAt: new Date(), animate: "all",
  });
  putToolCall(db, {
    turnId: "turn_1", seq: 0, tool: "check_film", caller: "director", ok: false,
    code: "E_NOFILM", detail: "no film", args: { run: "run_a" }, durationMs: 3,
  });
  log(runsRoot, "run_a", [
    { kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "ollama/qwen" },
    { kind: "stage:note", stage: "script", unitId: "s0", message: "outlining rockets" },
    { kind: "unit:done", stage: "script", unitId: "s0" },
    { kind: "stage:start", stage: "image", units: 2, reused: 1, providerId: "mlx/flux" },
    { kind: "unit:error", stage: "image", unitId: "image-0001", error: "sidecar died" },
    { kind: "run:end", status: "failed", outputs: ["/nowhere/render.mp4"] },
  ]);
  return { db, id, runsRoot };
}

describe("gatherChat", () => {
  test("a message nobody answered is a problem, with how long it has waited", async () => {
    const { db, id, runsRoot } = seeded();
    say(db, id, "you", { text: "make a 3D reel" });
    const facts = await gatherChat(db, id, { runsRoot, stages: STAGES });
    expect(facts?.problems).toContainEqual(expect.stringMatching(/^turn 4 has no reply yet, \d+ s after it was sent$/u));
  });

  test("an unknown thread is no facts at all", async () => {
    const { db, runsRoot } = seeded();
    expect(await gatherChat(db, "thr_nope", { runsRoot, stages: STAGES })).toBeUndefined();
  });

  test("the chat, its turns and the reply kinds", async () => {
    const { db, id, runsRoot } = seeded();
    deleteThread(db, id);
    const f = await gatherChat(db, id, { runsRoot, stages: STAGES });
    expect(f?.chat).toMatchObject({ id, title: "rockets", link: `http://127.0.0.1:4321/#/t/${id}`, deleted: true });
    expect(f?.turns.map((t) => t.kind ?? t.role)).toEqual(["you", "run", "you", "refused"]);
    expect(f?.turns[0]?.attachments).toEqual(["mine.png", "theirs.png"]);
    expect(f?.turns[1]).toMatchObject({ runId: "run_a", topic: "rockets", shape: "9:16 vertical", animate: "all" });
    expect(f?.turns[3]?.reason).toBe("A render is already going");
  });

  test("each run it started, folded from its log the way the API folds it", async () => {
    const { db, id, runsRoot } = seeded();
    const run = (await gatherChat(db, id, { runsRoot, stages: STAGES }))?.runs[0];
    expect(run).toMatchObject({ runId: "run_a", profile: "fast-animated", animate: "all", status: "failed", modelCalls: 0 });
    // Stages that never started are not part of what happened.
    expect(run?.stages.map((s) => s.stage)).toEqual(["script", "image"]);
    expect(run?.stages[0]).toMatchObject({ providerId: "ollama/qwen", planned: 1, produced: 1, notes: ["outlining rockets"] });
    expect(run?.stages[1]).toMatchObject({ planned: 2, reused: 1, failed: 1, errors: ["image-0001: sidecar died"] });
    expect(run?.failedTools).toEqual([{ tool: "check_film", code: "E_NOFILM", detail: "no film" }]);
    expect(run?.outputs).toEqual([{ path: "/nowhere/render.mp4", exists: false }]);
  });

  test("problems: refused, failed run, stage errors, a foreign attachment, a missing file", async () => {
    const { db, id, runsRoot } = seeded();
    const p = (await gatherChat(db, id, { runsRoot, stages: STAGES }))?.problems ?? [];
    expect(p.some((x) => x.includes("refused") && x.includes("A render is already going"))).toBe(true);
    expect(p.some((x) => x.includes("run_a") && x.includes("failed"))).toBe(true);
    expect(p.some((x) => x.includes("image") && x.includes("sidecar died"))).toBe(true);
    expect(p.some((x) => x.includes("theirs.png"))).toBe(true);
    expect(p.some((x) => x.includes("mine.png"))).toBe(false);
    expect(p.some((x) => x.includes("/nowhere/render.mp4"))).toBe(true);
  });

  test("a run with no log, and one whose log never ended long ago, are both problems", async () => {
    const { db, id, runsRoot } = seeded();
    say(db, id, "studio", { kind: "run", runId: "run_gone" });
    say(db, id, "studio", { kind: "run", runId: "run_hung" });
    log(runsRoot, "run_hung", [{ kind: "stage:start", stage: "script", units: 1, reused: 0, providerId: "x" }]);
    const f = await gatherChat(db, id, { runsRoot, stages: STAGES, now: Date.now() + 600_000 });
    expect(f?.runs.find((r) => r.runId === "run_gone")?.status).toBe("no log");
    expect(f?.runs.find((r) => r.runId === "run_hung")?.status).toBe("interrupted");
    expect(f?.problems.filter((x) => x.includes("run_gone") || x.includes("run_hung"))).toHaveLength(2);
  });
});
