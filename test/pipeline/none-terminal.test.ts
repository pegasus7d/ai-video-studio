import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline } from "@pipeline/run.ts";

/**
 * ADR 0014: `none` is a legal terminal — `[mlx/wan2.2-ti2v-5b, none]` means "try the
 * model, otherwise ship without". A model that is missing, or fails a unit, must cost
 * that unit's clip and nothing else: the film still composes, the beat keeps its still.
 */
const dir = mkdtempSync(join(tmpdir(), "none-terminal-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("a chain that ends in none", () => {
  test("units no provider made are dropped, not failures, and the film still renders", async () => {
    const mock = await loadProfile("profiles/mock.yaml");
    const profile = {
      ...mock, animate: "all" as const,
      route: { ...mock.route, video: ["mlx/wan2.2-ti2v-5b", "none"] },
      // Never a real model in a test: missing (unimportable) or this path, which does not exist.
      providers: { ...mock.providers, "mlx/wan2.2-ti2v-5b": { modelDir: join(dir, "no-model-here") } },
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
    const profile = { ...mock, animate: "all" as const, route: { ...mock.route, video: ["mlx/wan2.2-ti2v-5b"] },
      providers: { ...mock.providers, "mlx/wan2.2-ti2v-5b": { modelDir: join(dir, "no-model-here") } } };
    const result = await runPipeline({
      db: createDb(join(dir, "n.db")), profile, format: await loadFormat("formats/demo.yaml"),
      projectId: "p", runId: "run_strict", workDir: join(dir, "w2"), artifactsDir: join(dir, "art2"),
      seed: 0, topic: "t", targetMinutes: 1,
    });
    expect(result.failed.map((f) => f.stage)).toContain("video");
  });
});
