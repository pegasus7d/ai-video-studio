import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDb } from "@core/db/client.ts";
import { chainFor, loadFormat, loadRecipe } from "@core/config/load.ts";
import { runById, stageRunsFor } from "@core/manifest.ts";
import { runPipeline, type RunEvent } from "@pipeline/run.ts";
import { applyOverrides } from "@cli/redo.ts";
import { makeRunLog } from "@cli/run-log.ts";
import { replayBrief } from "@cli/brief.ts";
import { editsFlag } from "@cli/edits-flag.ts";
import { atClipRate } from "@shared/footage-format.ts";
import { animateFlag } from "@cli/animate-flag.ts";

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
    process.stderr.write(
      "usage: avs redo <stage> --from-run <id> [--run-id <id>] [--edits <path>] [--at-node <id>] [--set k=v]\n",
    );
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
  const loaded = await loadRecipe(prior.profileId);
  // A step switched on since (the finish of a painted film) is redone by its name, though that run never had it.
  if (!origin.some((r) => r.stage === stage) && (chainFor(loaded, stage)[0] ?? "none") === "none") {
    process.stderr.write(
      `run ${fromRun} has no ${stage} stage. It ran: ${origin.map((r) => r.stage).join(", ")}\n`,
    );
    return 1;
  }
  const edited = await editsFlag(flags["edits"]);
  if (!edited.ok) { process.stderr.write(`${edited.error}\n`); return 2; }

  // --run-id lets a supervisor name the run before the process starts, so it knows
  // which runs/<id>/run.log to follow without racing this process for the answer.
  const runId = flags["run-id"] ?? `run_${Date.now().toString(36)}`;
  const workDir = resolve("runs", runId);
  await mkdir(workDir, { recursive: true });
  // Reproduce what `avs run` writes into the profile, or params differ and the script, the
  // pictures and the voice are all made again on identical input.
  if (prior.fixtureDir !== "") {
    loaded.providers["fixture"] = { fixtureDir: prior.fixtureDir, ...loaded.providers["fixture"] };
    await replayBrief(loaded, resolve("runs", fromRun), { fixtureDir: prior.fixtureDir, topic: prior.topic, keep: workDir });
  }
  const profile = applyOverrides(loaded, sets);
  const log = makeRunLog(workDir);

  process.stdout.write(
    `avs redo ${stage}  from=${fromRun} profile=${prior.profileId} run=${runId}` +
      `${sets.length === 0 ? "" : `\n  ${sets.join("\n  ")}`}\n`,
  );

  const replayed = animateFlag(prior.animate);
  const result = await runPipeline({
    db, profile,
    format: await atClipRate(await loadFormat(`formats/${prior.formatId}.yaml`), prior.fixtureDir),
    projectId: prior.projectId, runId, workDir,
    artifactsDir: resolve("artifacts", prior.projectId),
    seed: prior.seed, topic: prior.topic, sources: prior.sources,
    targetMinutes: prior.targetMinutes,
    edits: edited.edits, fixtureDir: prior.fixtureDir,
    // The level the parent rendered at, so a re-render animates the same shots (ADR 0027).
    ...(replayed.ok && replayed.level !== undefined ? { animate: replayed.level } : {}),
    fromRun, ...(flags["at-node"] === undefined ? {} : { fromNode: flags["at-node"] }),
    force: [stage], set: sets.map((s) => s.slice(0, s.indexOf("=")).split(".").slice(1, -1).join(".")),
    onEvent: (e) => { log.event(e); report(e); },
  });

  const outputs = [...result.artifacts.values()]
    .flat()
    .map((a) => (a.out as { videoPath?: string } | null)?.videoPath)
    .filter((v): v is string => v !== undefined);
  log.end(result.failed.length > 0 ? "failed" : "done", outputs);
  await log.flush();

  for (const f of result.failed) process.stderr.write(`  FAILED ${f.stage}/${f.unitId}: ${f.error}\n`);
  return result.failed.length === 0 ? 0 : 1;
}
