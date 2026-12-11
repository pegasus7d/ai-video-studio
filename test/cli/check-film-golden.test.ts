import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { runTool } from "@core/tool-run.ts";
import { toolNamed } from "@core/tool-registry.ts";

/**
 * Routing a command through a tool must change nothing a person sees.
 *
 * The whole claim of this slice is that the tool surface adds no behaviour: it moves
 * existing functions behind one contract so two directors can reach them. A golden
 * captured from the command BEFORE the move is the only thing that can hold that
 * claim honestly — a test written against the new code would assert whatever the new
 * code does.
 *
 * Skips when the recorded run is gone (a fresh clone, a cleared manifest), because a
 * test that silently passes on absent data is worse than one that says it skipped.
 */
const GOLDEN = "test/fixtures/check-film-golden.json";
const RUNID = "test/fixtures/check-film-golden.runid";

const runRecorded = (): boolean => {
  const db = new Database("artifacts/manifest.db", { readonly: true });
  try { return db.query("SELECT 1 FROM runs WHERE run_id = ?").get(readFileSync(RUNID, "utf8").trim()) !== null; }
  finally { db.close(); }
};
const have = existsSync(GOLDEN) && existsSync(RUNID) && existsSync("artifacts/manifest.db") && runRecorded();
const withGolden = have ? test : test.skip;

describe("check_film, before and after the move", () => {
  withGolden("the findings are byte-identical to what the command printed", async () => {
    const runId = readFileSync(RUNID, "utf8").trim();
    const tool = toolNamed("check_film");
    expect(tool).toBeDefined();
    if (tool === undefined) return;

    const res = await runTool(tool, { run: runId } as never, {
      caller: "test", busy: () => false, budget: { left: () => 0, spend: () => {} },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { findings } = res.value as { findings: unknown[] };
    expect(`${JSON.stringify(findings, null, 2)}\n`).toBe(readFileSync(GOLDEN, "utf8"));
  });

  withGolden("the counts agree with the findings they summarise", async () => {
    const runId = readFileSync(RUNID, "utf8").trim();
    const tool = toolNamed("check_film");
    if (tool === undefined) return;
    const res = await runTool(tool, { run: runId } as never, {
      caller: "test", busy: () => false, budget: { left: () => 0, spend: () => {} },
    });
    if (!res.ok) return;
    const { findings, counts } = res.value as {
      findings: Array<{ level: string }>;
      counts: Record<string, number>;
    };
    const tally = findings.reduce<Record<string, number>>((a, f) => {
      a[f.level] = (a[f.level] ?? 0) + 1; return a;
    }, {});
    for (const [level, n] of Object.entries(tally)) expect(counts[level]).toBe(n);
  });
});
