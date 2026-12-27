import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline } from "@pipeline/run.ts";

/**
 * ADR 0014: `none` is a legal terminal — `[sdcpp/minimax-h3, none]` means "try the
 * model, otherwise ship without". A model that is missing, or fails a unit, must cost
 * that unit's clip and nothing else: the film still composes, the beat keeps its still.
 */
const dir = mkdtempSync(join(tmpdir(), "none-terminal-"));
// Never the real painter in a test: its script is missing, whatever this machine has.
const before = process.env["AVS_H3"];
beforeEach(() => { process.env["AVS_H3"] = join(dir, "no-painter-here"); });
afterAll(() => {
  if (before === undefined) delete process.env["AVS_H3"]; else process.env["AVS_H3"] = before;
  rmSync(dir, { recursive: true, force: true });
});

describe("a chain that ends in none", () => {
  test("units no provider made are dropped, not failures, and the film still renders", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = {
      ...mock, animate: "all" as const,
      route: { ...mock.route, video: ["sdcpp/minimax-h3", "none"] },
    };
    const notes: string[] = [];
    const result = await runPipeline({
      db: createDb(join(dir, "m.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_none", workDir: join(dir, "w"), artifactsDir: join(dir, "art"),
      seed: 0, topic: "t", targetMinutes: 1,
      onEvent: (e) => { if (e.kind === "stage:note" && e.stage === "video") notes.push(e.message); },
    });
    expect(result.failed).toEqual([]);
    expect(result.artifacts.get("render")?.length).toBe(1);
    expect(result.artifacts.get("video") ?? []).toEqual([]);
    expect(notes.some((n) => n.startsWith("shipping without"))).toBe(true);
  });

  test("a chain with no none still fails what it could not make", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = { ...mock, animate: "all" as const, route: { ...mock.route, video: ["sdcpp/minimax-h3"] } };
    const result = await runPipeline({
      db: createDb(join(dir, "n.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_strict", workDir: join(dir, "w2"), artifactsDir: join(dir, "art2"),
      seed: 0, topic: "t", targetMinutes: 1,
    });
    expect(result.failed.map((f) => f.stage)).toContain("video");
  });

  test("a unit the model passes on is a note, not an error, and the shot keeps its still", async () => {
    // The painter is there, and a plain still has no reference pictures for it to paint from.
    process.env["AVS_H3"] = join(dir, "h3.sh");
    writeFileSync(join(dir, "h3.sh"), "exit 1\n");
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = { ...mock, animate: "hero" as const, route: { ...mock.route, video: ["sdcpp/minimax-h3", "none"] }, providers: { ...mock.providers, "sdcpp/minimax-h3": { takes: 1 } } };
    const notes: string[] = [];
    const errors: unknown[] = [];
    const result = await runPipeline({
      db: createDb(join(dir, "s.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_still", workDir: join(dir, "w3"), artifactsDir: join(dir, "art3"),
      seed: 0, topic: "t", targetMinutes: 1,
      onEvent: (e) => {
        if (e.kind === "stage:note" && e.stage === "video") notes.push(e.message);
        if (e.kind === "unit:error") errors.push(e);
      },
    });
    expect(result.failed).toEqual([]);
    expect(errors).toEqual([]);
    expect(result.artifacts.get("video") ?? []).toEqual([]);
    expect(result.artifacts.get("render")?.length).toBe(1);
    expect(notes.some((n) => n.includes("passed it on"))).toBe(true);
  });
});
