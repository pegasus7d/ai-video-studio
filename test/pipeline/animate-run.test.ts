import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runById } from "@core/manifest.ts";
import { runPipeline } from "@pipeline/run.ts";
import { animateFlag } from "@cli/animate-flag.ts";

/** The animate level (ADR 0027) is a run input: `--animate` over the profile's, recorded on the run. */
const dir = mkdtempSync(join(tmpdir(), "animate-run-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = async (runId: string, animate?: "off" | "hero" | "all") => {
  const db = createDb(join(dir, `${runId}.db`));
  await runPipeline({
    db, profile: await loadProfile("profiles/mock.yaml"), format: await loadFormat("formats/demo.yaml"),
    projectId: "p", runId, workDir: join(dir, runId), artifactsDir: join(dir, "art"),
    seed: 0, topic: "t", targetMinutes: 1, ...(animate === undefined ? {} : { animate }),
  });
  return runById(db, runId);
};

describe("the animate level on a run", () => {
  test("the flag's level is recorded", async () => {
    expect((await run("run_all", "all"))?.animate).toBe("all");
  });
  test("no flag: the profile's, hero by default", async () => {
    expect((await run("run_default"))?.animate).toBe("hero");
  });
});

describe("--animate", () => {
  test("takes off, hero or all; absent is the profile's; anything else is refused with the choices", () => {
    expect(animateFlag(undefined)).toEqual({ ok: true });
    expect(animateFlag("all")).toEqual({ ok: true, level: "all" });
    expect(animateFlag("some")).toEqual({ ok: false, error: "--animate takes off, hero or all, not 'some'" });
  });
  test("a recorded level replays; a run from before the column has none", () => {
    expect(animateFlag("hero")).toEqual({ ok: true, level: "hero" });
    expect(animateFlag("")).toEqual({ ok: true });
  });
});
