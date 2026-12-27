import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { castCheck } from "@cli/cast-check.ts";
import { createDb } from "@core/db/client.ts";
import { linkRunArtifact, put, putRun } from "@core/manifest.ts";

/** After a film: did each character's lines come out in their own voice? Read from what the voice tool recorded for each line. */
const dir = mkdtempSync(join(tmpdir(), "cast-check-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = createDb(join(dir, "m.db"));
const row = (runId: string, stage: string, unitId: string, out: object) => {
  const a = put(db, {
    stage, unitId, inputHash: `${runId}${unitId}`, providerId: "t", providerVersion: "1", paramsHash: "p", seed: 0, formatId: "demo", projectId: "p", runId,
    status: "ok", paths: [], out, parents: [], durationMs: 1, costUsd: 0, error: null,
  });
  linkRunArtifact(db, runId, a, false);
};
const film = (runId: string, spoken: Array<string | undefined>) => {
  putRun(db, { runId, projectId: "p", formatId: "demo", profileId: "mock", topic: "t", targetMinutes: 1, seed: 0, startedAt: new Date() });
  const beat = (index: number, who: string, voice: string) => ({ index, text: `line ${index}`, shot: { prompt: "p", about: "a", refs: ["r"], talk: { who, voice } } });
  row(runId, "beats", "beats-0000", { beats: [beat(0, "Vikram", "Vasant"), beat(1, "Betaal", "Anirban"), { index: 2, text: "wind", shot: { prompt: "p", about: "a", refs: ["r"], talk: {} } }] });
  spoken.forEach((voice, i) => row(runId, "tts", `tts-000${i}`, { audioPath: "a.wav", durationMs: 1, sampleRate: 1, ...(voice === undefined ? {} : { voice }) }));
  return castCheck(db, runId);
};
test("every line in its character's own voice", () => {
  expect(film("run_ok", ["Vasant", "Anirban"])).toEqual([
    { line: 1, who: "Vikram", assigned: "Vasant", spoken: "Vasant", ok: true }, { line: 2, who: "Betaal", assigned: "Anirban", spoken: "Anirban", ok: true },
  ]);
});
test("a line in another voice, or with no record of who spoke it, is not passed", () => {
  expect(film("run_bad", ["Vasant", "hf_alpha"]).map((l) => l.ok)).toEqual([true, false]);
  expect(film("run_old", ["Vasant", undefined])[1]).toMatchObject({ spoken: undefined, ok: false });
});
