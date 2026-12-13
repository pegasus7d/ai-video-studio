import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { EditOp, foldLog } from "@core/edits.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline, type RunEvent } from "@pipeline/run.ts";

/**
 * A renderer that cannot draw a film passes it down the chain (ADR 0017). That is the chain
 * working, not a failure: the run's stage errors stay empty and the hand-off is a note
 * (i2v #8 — every animated film went ffmpeg/kenburns -> browser/hyperframes and showed an Error).
 */
const dir = mkdtempSync(join(tmpdir(), "declined-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("a renderer passing a film it cannot draw", () => {
  test("is a note, not a unit error, and the next renderer draws it", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = { ...mock, route: { ...mock.route, render: ["ffmpeg/kenburns", "mock/render"] } };
    const events: RunEvent[] = [];
    const result = await runPipeline({
      db: createDb(join(dir, "d.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_declined", workDir: join(dir, "w"), artifactsDir: join(dir, "art"),
      seed: 0, topic: "t", targetMinutes: 1,
      // A title is a block: a v2 film ffmpeg/kenburns cannot draw.
      edits: foldLog([EditOp.parse({ op: "title", shot: "shot-0000", text: "Hello" })]),
      onEvent: (e) => events.push(e),
    });
    expect(result.failed).toEqual([]);
    expect(result.artifacts.get("render")?.length).toBe(1);
    expect(events.filter((e) => e.kind === "unit:error")).toEqual([]);
    const notes = events.flatMap((e) => (e.kind === "stage:note" && e.stage === "render" ? [e.message] : []));
    expect(notes.some((n) => n.includes("ffmpeg/kenburns") && n.includes("blocks"))).toBe(true);
  });

  test("a voice that speaks another language passes every line on with ONE note, not one a line", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = { ...mock, route: { ...mock.route, tts: ["mlx/maya2", "mock/tts"] } };
    const events: RunEvent[] = [];
    const result = await runPipeline({
      db: createDb(join(dir, "t.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p2", runId: "run_declined_tts", workDir: join(dir, "w2"), artifactsDir: join(dir, "art2"),
      seed: 0, topic: "t", targetMinutes: 1, onEvent: (e) => events.push(e),
    });
    expect(result.failed).toEqual([]);
    expect((result.artifacts.get("tts")?.length ?? 0)).toBeGreaterThan(1);
    const notes = events.flatMap((e) => (e.kind === "stage:note" && e.stage === "tts" && e.message.includes("mlx/maya2") ? [e.message] : []));
    expect(notes.length).toBe(1);
  });
});
