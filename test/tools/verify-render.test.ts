import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseTimeline, type Timeline } from "@core/timeline.ts";
import { createDb } from "@core/db/client.ts";
import { budgetOf } from "@core/tool.ts";
import { runTool } from "@core/tool-run.ts";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { verifyRender } from "@shared/render-verify.ts";
import verifyRenderTool from "@tools/verify_render.ts";

/**
 * Does the file that came out match the film that was asked for?
 *
 * The expectation is fixed from the Timeline, which exists before any render, and the
 * file is then read in full and seeked three times. Every check says `passed`,
 * `failed` or `not_run` — and a check that could not run is never reported as passed,
 * because "nothing failed" and "nothing was looked at" are different claims.
 */
const film = (durationMs: number): Timeline => parseTimeline({
  version: 1,
  canvas: { width: 320, height: 180, fps: 30 },
  assets: { a: "a.png" },
  segments: [{
    id: "body", kind: "body", startMs: 0, durationMs,
    shots: [{ id: "shot-0000", assetId: "a", startMs: 0, durationMs,
      from: { x: 0, y: 0, w: 1, h: 1 }, to: { x: 0, y: 0, w: 0.9, h: 0.9 } }],
    captions: [],
  }],
  audio: [{ id: "n0", assetId: "a", role: "narration", startMs: 0, gainDb: 0 }],
});

const dir = mkdtempSync(join(tmpdir(), "verify-"));
const bin = await resolveFfmpeg().catch(() => undefined);
const withFfmpeg = bin === undefined ? test.skip : test;

/** A small real MP4 with a tone: what a render of `seconds` would be. */
async function clip(name: string, seconds: number): Promise<string> {
  const out = join(dir, name);
  await runCommand(bin!.path, [
    "-y", "-v", "error",
    "-f", "lavfi", "-i", `testsrc=size=320x180:rate=30:duration=${seconds}`,
    "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`,
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-shortest", "-movflags", "+faststart", out,
  ]);
  return out;
}

describe("verify_render", () => {
  withFfmpeg("a file 2 s short of its Timeline is failed: duration", async () => {
    const v = await verifyRender(film(4000), await clip("short.mp4", 2));
    expect(v.evidence.duration).toBe("failed");
    expect(v.evidence.size).toBe("passed");
    expect(v.problems.join(" ")).toContain("duration");
  });

  withFfmpeg("a file that matches passes every check, and still lists what it did not establish", async () => {
    const v = await verifyRender(film(3000), await clip("good.mp4", 3));
    expect(Object.values(v.evidence).every((s) => s === "passed")).toBe(true);
    expect(v.remaining.length).toBeGreaterThan(0);
  });

  test("a rule that needs a file and has none is not_run, never passed", async () => {
    const v = await verifyRender(film(4000), undefined);
    const states = Object.values(v.evidence);
    expect(states.length).toBeGreaterThan(0);
    expect(states.every((s) => s === "not_run")).toBe(true);
  });

  test("through the tool: a run with nothing recorded is a refusal, not a pass", async () => {
    const dbPath = join(dir, "m.db");
    createDb(dbPath);
    const res = await runTool(verifyRenderTool as never, { run: "run_nope" } as never,
      { caller: "test", busy: () => false, budget: budgetOf(1), dbPath });
    expect(res.ok).toBe(false);
  });
});
