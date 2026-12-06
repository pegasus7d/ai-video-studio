import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline } from "@pipeline/run.ts";
import { trace } from "@cli/trace.ts";

const dir = mkdtempSync(join(tmpdir(), "avs-trace-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let db: Db;
beforeAll(async () => {
  db = createDb(join(dir, "m.db"));
  await runPipeline({
    db,
    profile: await loadProfile("profiles/mock.yaml"),
    format: await loadFormat("formats/demo.yaml"),
    projectId: "tr", runId: "run_tr",
    workDir: join(dir, "w"), artifactsDir: join(dir, "a"),
    seed: 0, topic: "t", targetMinutes: 1,
  });
});

describe("avs trace", () => {
  test("defaults to the most recent run", () => {
    const { text, found } = trace(db, {});
    expect(found).toBe(true);
    expect(text).toContain("run run_tr");
  });

  test("summarises each stage with unit counts and a provider", () => {
    const { text } = trace(db, {});
    expect(text).toContain("mock/tts");
    expect(text).toContain("pure:compose");
    expect(text).toMatch(/tts\s+8/);
  });

  test("filters to one stage", () => {
    const { text } = trace(db, { stage: "image" });
    expect(text).toContain("mock/image");
    expect(text).not.toContain("mock/tts");
  });

  test("a single unit shows its lineage, which is the debugging case", () => {
    const { text } = trace(db, { unitId: "compose-0000" });
    expect(text).toContain("compose/compose-0000");
    expect(text).toContain("parents");
    // compose folds beats, tts, stt and image, so all four must appear as parents.
    for (const stage of ["beats/", "tts/", "stt/", "image/"]) expect(text).toContain(stage);
  });

  test("a root unit reports no parents rather than looking broken", () => {
    expect(trace(db, { unitId: "script-0000" }).text).toContain("(root)");
  });

  test("--failed finds nothing on a clean run", () => {
    expect(trace(db, { failedOnly: true }).found).toBe(false);
  });

  test("--json exports rows verbatim, as ADR 0010 requires of an export", () => {
    const { text } = trace(db, { json: true });
    const rows = JSON.parse(text) as { stage: string; id: string }[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]?.id).toMatch(/^[0-9a-f]{64}$/);
  });

  test("says so plainly when a database holds no runs", () => {
    const empty = createDb(join(dir, "empty.db"));
    expect(trace(empty, {}).found).toBe(false);
    expect(trace(empty, {}).text).toContain("no runs");
  });
});
