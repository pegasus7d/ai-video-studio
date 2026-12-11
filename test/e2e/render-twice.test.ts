import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, type Db } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline, type RunResult } from "@pipeline/run.ts";
import { stageRunsFor } from "@core/manifest.ts";
import { Edits } from "@core/edits.ts";

/**
 * Rendering the same film twice must be nearly free.
 *
 * This is the claim the whole director design rests on, and until now it was an
 * argument rather than a measurement. If a second render costs a second full run,
 * a director cannot afford to look at its own work: every "render it and check"
 * would be forty minutes of GPU, and the loop that makes a film better is exactly
 * a loop of rendering and checking.
 *
 * It holds because the pipeline is content-addressed, not because anything caches
 * deliberately. `artifactId` hashes everything that made a unit, so a re-run that
 * hashes the same is a hit. The edits fold into compose's input, so an edit that
 * changes nothing produces the same Timeline bytes and the render below it is
 * untouched.
 */
const dir = mkdtempSync(join(tmpdir(), "avs-twice-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = async (db: Db, runId: string, edits?: unknown): Promise<RunResult> =>
  runPipeline({
    db,
    profile: await loadProfile("profiles/mock.yaml"),
    format: await loadFormat("formats/demo.yaml"),
    projectId: "twice",
    runId,
    workDir: join(dir, "work"),
    artifactsDir: join(dir, "artifacts"),
    seed: 0,
    topic: "The last climb of Mallory and Irvine",
    targetMinutes: 1,
    // Through the real parser, as every caller does: a raw object missing
    // `captions` is not an Edits, and passing one would test a shape nothing sends.
    ...(edits === undefined ? {} : { edits: Edits.parse(edits) }),
  });

let db: Db;
let first: RunResult;
let second: RunResult;
let edited: RunResult;

beforeAll(async () => {
  db = createDb(join(dir, "manifest.db"));
  first = await run(db, "run_one");
  second = await run(db, "run_two");
  // Longer, not shorter: speech cannot be trimmed, and `checkOp` refuses a retime
  // below its narration. A test that used an illegal edit would measure the refusal.
  edited = await run(db, "run_three", { shots: { "shot-0001": { seconds: 8 } } });
});

/**
 * Read from `stage_runs`, not from the result in memory. ADR 0010: the trace IS the
 * manifest, and what a director would read back is the row — so the row is what this
 * test holds. A field that agreed with the table only until someone forgot to write
 * it would be the weaker assertion.
 */
const reusedIn = (runId: string, stage: string): number =>
  stageRunsFor(db, runId).find((s) => s.stage === stage)?.reused ?? -1;
const producedIn = (runId: string, stage: string): number =>
  stageRunsFor(db, runId).find((s) => s.stage === stage)?.produced ?? -1;

describe("the same film, twice", () => {
  test("the first run actually produces a render", () => {
    expect(producedIn("run_one", "render")).toBe(1);
  });

  test("the second produces nothing at all — every stage is a hit", () => {
    for (const stage of ["script", "beats", "tts", "stt", "image", "compose", "render"]) {
      expect(`${stage}: ${producedIn("run_two", stage)}`).toBe(`${stage}: 0`);
    }
  });

  test("and the second's render is the SAME artifact, not an identical copy", () => {
    const a = first.artifacts.get("render")?.[0]?.id;
    const b = second.artifacts.get("render")?.[0]?.id;
    expect(b).toBe(a as string);
  });
});

describe("an edit that changes the film", () => {
  test("recomputes compose, because the edits fold into its input", () => {
    expect(producedIn("run_three", "compose")).toBe(1);
  });

  test("but reuses everything the edit did not touch", () => {
    for (const stage of ["script", "beats", "tts", "stt", "image"]) {
      expect(`${stage}: ${producedIn("run_three", stage)}`).toBe(`${stage}: 0`);
    }
    expect(reusedIn("run_three", "image")).toBeGreaterThan(0);
  });

  test("the render is genuinely different, so the edit reached the screen", () => {
    expect(edited.artifacts.get("render")?.[0]?.id)
      .not.toBe(first.artifacts.get("render")?.[0]?.id);
  });
});
