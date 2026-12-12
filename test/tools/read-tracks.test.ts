import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { linkRunArtifact, put } from "@core/manifest.ts";
import { budgetOf, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import analyze from "@tools/analyze.ts";
import readTracks from "@tools/read_tracks.ts";

const dir = mkdtempSync(join(tmpdir(), "read-tracks-"));
const dbPath = join(dir, "m.db");
const db = createDb(dbPath);
const tracksPath = join(dir, "t.json");
const lost = { status: "unresolved", reason: "no hand found", hands: [] };
const hand = { status: "measured", hands: [{ side: "R", sideFrom: "model", score: 0.9, points: Array.from({ length: 21 }, () => [0.5, 0.5]) }] };
writeFileSync(tracksPath, JSON.stringify({ fps: 10, width: 720, height: 405,
  frames: [{ tMs: 0, ...hand }, { tMs: 100, ...hand }, { tMs: 200, ...lost }, { tMs: 300, ...lost }, { tMs: 400, ...lost }] }));

const row = (stage: string, providerId: string, out: unknown) => put(db, {
  projectId: "p", formatId: "long", stage, unitId: `${stage}-0000`, inputHash: "h", providerId,
  providerVersion: "1.0.0", paramsHash: "x", seed: 0, runId: "run_t", status: "ok", paths: [], out,
  parents: [], durationMs: 1, costUsd: 0, error: null,
});
const measured = { fps: 10, frames: 5, measured: 2, width: 720, height: 405, loadMs: 900, peakMemoryGB: 0.3 };
linkRunArtifact(db, "run_t", row("landmarks", "mediapipe/tasks", { tracksPath, ...measured }), false);
linkRunArtifact(db, "run_t", row("matte", "mediapipe/selfie",
  { maskPath: "/m.mkv", coverage: [0.2, 0.4, 0, 0, 0], ...measured }), true);

const cameraPath = join(dir, "c.json");
const locked = (tMs: number) => ({ tMs, status: "measured", anchorMs: 0, anchorToFrame: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] });
writeFileSync(cameraPath, JSON.stringify({ fps: 10, width: 720, height: 405, frames: [locked(0), locked(100), locked(200),
  { tMs: 300, status: "unresolved", reason: "matches do not fit one plane (parallax?): 0.31 on it" }, locked(400)] }));
linkRunArtifact(db, "run_t", row("camera", "opencv/planar", { cameraPath, ...measured, measured: 4 }), false);

const ctx = (over: Partial<ToolContext> = {}): ToolContext =>
  ({ caller: "test", busy: () => false, budget: budgetOf(1), dbPath, ...over });

describe("read_tracks", () => {
  test("says when the hands are in view, how much was measured, and by whom", async () => {
    const res = await runTool(readTracks as never, { run: "run_t" } as never, ctx());
    if (!res.ok) throw new Error(res.detail);
    const clip = (res.value as { clips: Array<Record<string, unknown>> }).clips[0]!;
    expect(clip["hands"]).toMatchObject({ provider: "mediapipe/tasks", measured: 0.4, spans: [{ fromMs: 0, toMs: 200 }] });
    expect(clip["matte"]).toMatchObject({ provider: "mediapipe/selfie", measured: 0.4, meanCoverage: 0.3 });
  });

  test("says how much of the clip the camera was locked, and where and why it was lost (S14)", async () => {
    const res = await runTool(readTracks as never, { run: "run_t" } as never, ctx());
    if (!res.ok) throw new Error(res.detail);
    const clip = (res.value as { clips: Array<Record<string, unknown>> }).clips[0]!;
    expect(clip["camera"]).toEqual({ provider: "opencv/planar", locked: 0.8,
      lost: [{ fromMs: 300, toMs: 400, reason: "matches do not fit one plane (parallax?): 0.31 on it" }] });
  });

  test("an analysis that never ran is named, never silently absent", async () => {
    const res = await runTool(readTracks as never, { run: "run_t" } as never, ctx());
    if (!res.ok) throw new Error(res.detail);
    expect((res.value as { notRun: string[] }).notRun).toEqual(["shots"]);
  });
});

describe("analyze", () => {
  test("starts the measuring of an existing footage run, and costs minutes", async () => {
    const started: unknown[] = [];
    const res = await runTool(analyze as never, { run: "run_t" } as never,
      ctx({ spawn: async (req) => { started.push(req); return "run_m"; } }));
    expect(res.ok).toBe(true);
    expect(started).toEqual([{ kind: "analyze", fromRun: "run_t" }]);
    expect(analyze.meta.costs).toBe("minutes");
  });

  test("a caller that cannot start runs is refused", async () => {
    expect((await runTool(analyze as never, { run: "run_t" } as never, ctx())).ok).toBe(false);
  });
});
