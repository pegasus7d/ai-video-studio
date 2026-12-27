import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { linkRunArtifact, put } from "@core/manifest.ts";
import { budgetOf, type ToolContext } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import readTimeline from "@tools/read_timeline.ts";
import checkFilm from "@tools/check_film.ts";
import proposeEdit from "@tools/propose_edit.ts";

/**
 * The tools read a footage film as the v2 it is (S6 left them reading v1, refusing a
 * footage film by name). `read_timeline` lists clips and overlays by stable id — the
 * ids every clip op names — so a model never has to guess a target.
 */
const dbPath = join(mkdtempSync(join(tmpdir(), "footage-tools-")), "m.db");
const db = createDb(dbPath);
const film = buildFootage({
  canvas: { width: 640, height: 360, fps: 30 },
  assets: { "clip-0000": "a.mp4", "clip-0001": "b.mp4" },
  clips: [
    { assetId: "clip-0000", name: "welcome.mov", durationMs: 6000, hasAudio: true,
      words: [{ word: "Welcome", startMs: 200, endMs: 700 }, { word: "back.", startMs: 750, endMs: 1200 }] },
    { assetId: "clip-0001", durationMs: 4000, hasAudio: false },
  ],
  clipOps: [{ op: "place", asset: "clip-0001", over: "clip-0000", slot: "bottomRight", fromMs: 0, seconds: 2 }],
});
const compose = put(db, {
  projectId: "p", formatId: "f", stage: "compose", unitId: "compose-0000", inputHash: "h", providerId: "",
  providerVersion: "", paramsHash: "", seed: 0, runId: "run_f", status: "ok", paths: [],
  out: { timelinePath: "/gone.json", timeline: film }, parents: [], durationMs: 1, costUsd: 0, error: null,
});
linkRunArtifact(db, "run_f", compose, false);

const ctx: ToolContext = { caller: "test", busy: () => false, budget: budgetOf(2), dbPath };
const call = async (tool: unknown, args: unknown) => runTool(tool as never, args as never, ctx);
const value = <T>(r: Awaited<ReturnType<typeof call>>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.detail}`);
  return r.value as T;
};

describe("read_timeline on a footage film", () => {
  test("returns the v2 film and one line per clip and overlay, by stable id", async () => {
    const out = value<{ timeline: { version: number }; catalogue: string }>(await call(readTimeline, { run: "run_f" }));
    expect(out.timeline.version).toBe(2);
    const lines = out.catalogue.split("\n");
    expect(lines[0]).toContain("clip-0000");
    expect(lines[0]).toContain("source 0.0s–6.0s of 6.0s");
    expect(lines[0]).toContain("Welcome back.");
    expect(lines[0]).toContain("welcome.mov");
    expect(lines[1]).toContain("clip-0001");
    expect(lines[1]).toContain("no sound");
    expect(lines[2]).toContain("pip-1");
    expect(lines[2]).toContain("over clip-0000");
  });
});

describe("check_film --source timeline on a footage film", () => {
  test("checks what applies to footage, and says the rest did not run", async () => {
    const out = value<{ evidence: Record<string, string> }>(await call(checkFilm, { run: "run_f", source: "timeline" }));
    expect(out.evidence["blank_span"]).toBe("passed");
    expect(out.evidence["shot_overlong"]).toBe("not_run");
  });
});

describe("propose_edit with clip ops", () => {
  test("stages ops the film can take", async () => {
    const out = value<{ described: string[] }>(await call(proposeEdit, {
      run: "run_f", facts: [], film, instruction: "start clip 1 at one second",
      ops: [{ op: "trim", clip: "clip-0000", edge: "start", toMs: 1000 }],
    }));
    expect(out.described[0]).toContain("welcome.mov");
  });

  test("refuses collateral before any row is written, naming the code", async () => {
    const r = await call(proposeEdit, {
      run: "run_f", facts: [], film, instruction: "mute clip 1",
      ops: [{ op: "audio", clip: "clip-0000", keep: false }, { op: "delete", clip: "clip-0001" }],
    });
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.detail).toMatch(/^collateral: /u);
  });
});
