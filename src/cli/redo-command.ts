import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runById, stageRunsFor } from "@core/manifest.ts";
import { runPipeline, type RunEvent } from "@pipeline/run.ts";
import { applyOverrides } from "@cli/redo.ts";

/**
 * Re-run ONE stage against the frozen upstream of an earlier run.
 *
 * Both AGENTS.md and CLAUDE.md point at this as the way to iterate: a 40-minute render
 * to test a one-line change is waste. It works because a provider's settings are hashed
 * into `paramsHash`, so an override invalidates exactly the units that depend on it.
 */
export async function redoCommand(
  tail: ReadonlyArray<string>,
  parseFlags: (args: ReadonlyArray<string>) => Record<string, string>,
  report: (e: RunEvent) => void,
): Promise<number> {
  const [stage, ...rest] = tail;
  if (stage === undefined) {
    process.stderr.write("usage: avs redo <stage> --from-run <id> [--set k=v]\n");
    return 2;
  }
  const sets = rest.flatMap((a, i) => (a === "--set" ? [rest[i + 1] ?? ""] : []));
  const flags = parseFlags(rest.filter((a, i) => a !== "--set" && rest[i - 1] !== "--set"));
  const fromRun = flags["from-run"];
  if (fromRun === undefined) {
    process.stderr.write("avs redo needs --from-run <id>\n");
    return 2;
  }

  const db = createDb(join("artifacts", "manifest.db"));
  const prior = runById(db, fromRun);
  if (prior === undefined) {
    process.stderr.write(
      `no run ${fromRun} recorded. \`avs trace\` lists what there is.\n` +
        "Runs from before the `runs` table existed cannot be replayed.\n",
    );
    return 1;
  }
  const origin = stageRunsFor(db, fromRun);
  if (!origin.some((r) => r.stage === stage)) {
    process.stderr.write(
      `run ${fromRun} has no ${stage} stage. It ran: ${origin.map((r) => r.stage).join(", ")}\n`,
    );
    return 1;
  }
  const profile = applyOverrides(await loadProfile(`profiles/${prior.profileId}.yaml`), sets);
  const runId = `run_${Date.now().toString(36)}`;
  const workDir = resolve("runs", runId);
  await mkdir(workDir, { recursive: true });

  process.stdout.write(
    `avs redo ${stage}  from=${fromRun} profile=${prior.profileId} run=${runId}` +
      `${sets.length === 0 ? "" : `\n  ${sets.join("\n  ")}`}\n`,
  );

  const result = await runPipeline({
    db, profile,
    format: await loadFormat(`formats/${prior.formatId}.yaml`),
    projectId: prior.projectId, runId, workDir,
    artifactsDir: resolve("artifacts", prior.projectId),
    seed: prior.seed, topic: prior.topic, sources: prior.sources,
    targetMinutes: prior.targetMinutes,
    force: [stage],
    onEvent: report,
  });
  for (const f of result.failed) process.stderr.write(`  FAILED ${f.stage}/${f.unitId}: ${f.error}\n`);
  return result.failed.length === 0 ? 0 : 1;
}
