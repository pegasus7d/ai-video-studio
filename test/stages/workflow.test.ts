import { describe, expect, test } from "bun:test";
import type { Artifact } from "@core/db/schema.ts";
import type { RunContext } from "@core/run-context.ts";
import stage from "@stages/workflow/stage.ts";

/** ADR 0049: a free node works on each thing the node before it made, whatever kind made it. */
const row = (kind: string, unitId: string, out: unknown): Artifact => ({ stage: kind, unitId, out } as unknown as Artifact);
const ctx = { seed: 10 } as RunContext;

describe("workflow stage", () => {
  test("declares its kind, and no inputs of its own: the recipe wires one in", () => {
    expect(stage.kind).toBe("workflow");
    expect(stage.upstream).toEqual([]);
  });
  test("one unit a clip, keeping the shot's number, with the file and what it is", async () => {
    const units = await stage.plan([row("video", "video-000", { clipPath: "a.mp4", durationMs: 9 }), row("video", "video-002", { clipPath: "c.mp4", durationMs: 9 })], ctx);
    expect(units.map((u) => [u.unitId, u.input, u.seed])).toEqual([
      ["workflow-000", { file: "a.mp4", medium: "clip" }, 10], ["workflow-002", { file: "c.mp4", medium: "clip" }, 12],
    ]);
  });
  test("pictures and sound by their own field; a kind that makes none of the three gives no unit", async () => {
    const units = await stage.plan([row("image", "image-001", { imagePath: "p.png" }), row("tts", "tts-001", { audioPath: "s.wav" }), row("beats", "beats", { beats: [] })], ctx);
    expect(units.map((u) => u.input)).toEqual([{ file: "p.png", medium: "picture" }, { file: "s.wav", medium: "sound" }]);
  });
});
