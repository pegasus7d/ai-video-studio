#!/usr/bin/env bun
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile } from "@core/config/load.ts";
import { runPipeline } from "@pipeline/run.ts";
import { makeRunLog } from "@cli/run-log.ts";
import { diagnose, fetchWeights } from "@cli/doctor.ts";
import { trace } from "@cli/trace.ts";
import { redoCommand } from "@cli/redo-command.ts";
import { withFixtureImages } from "@cli/fixture-assets.ts";
import { report } from "@cli/report.ts";

const USAGE = `avs run <fixtureDir> [options]
avs doctor [--profile <id>] [--fetch]
avs trace  [--run <id>] [--project <id>] [--stage <kind>] [--unit <id>] [--failed] [--json]
           [--llm [--full]]   every LLM prompt and response, in order
avs redo <stage> --from-run <id> [--set providers.<id>.<key>=<value> ...]

  redo re-runs ONE stage against the frozen upstream of an earlier run, instead of
  paying for a whole render to test a one-line change. Downstream stages follow,
  because their inputs changed.

  --fetch          pre-download the weights the profile needs, so a first
                   render is a render and not a silent download
  --profile <id>   routing profile (default: base)
  --format <id>    output shape    (default: demo)
  --topic <text>   overrides <fixtureDir>/topic.txt
  --minutes <n>    target length for the script stage (default: 1)
  --seed <n>       default: 0
  --project <id>   default: the fixture directory name
`;

async function main(argv: string[]): Promise<number> {
  const [command, ...tail] = argv;

  if (command === "redo") {
    return redoCommand(tail, parseFlags, report);
  }

  if (command === "trace") {
    const bare = ["--failed", "--json", "--llm", "--full"];
    const flags = parseFlags(tail.filter((a) => !bare.includes(a)));
    const db = createDb(join("artifacts", "manifest.db"));
    const { text, found } = trace(db, {
      ...(flags["run"] === undefined ? {} : { runId: flags["run"] }),
      ...(flags["project"] === undefined ? {} : { projectId: flags["project"] }),
      ...(flags["stage"] === undefined ? {} : { stage: flags["stage"] }),
      ...(flags["unit"] === undefined ? {} : { unitId: flags["unit"] }),
      failedOnly: tail.includes("--failed"),
      json: tail.includes("--json"),
      llm: tail.includes("--llm"),
      full: tail.includes("--full"),
    });
    process.stdout.write(text);
    return found ? 0 : 1;
  }

  if (command === "doctor") {
    const flags = parseFlags(tail.filter((a) => a !== "--fetch"));
    const profile = await loadProfile(`profiles/${flags["profile"] ?? "base"}.yaml`);

    if (tail.includes("--fetch")) {
      process.stdout.write(`fetching weights for profile ${profile.id}\n`);
      const ok = await fetchWeights(profile, (l) => process.stdout.write(`${l}\n`));
      if (!ok) return 1;
    }

    const findings = await diagnose(profile);
    const label = { ok: "ok  ", warn: "warn", fail: "FAIL" } as const;
    for (const f of findings) {
      process.stdout.write(`  ${label[f.level]}  ${f.name.padEnd(46)} ${f.detail}\n`);
      if (f.fix !== undefined) process.stdout.write(`        -> ${f.fix}\n`);
    }
    const failed = findings.filter((f) => f.level === "fail").length;
    const warned = findings.filter((f) => f.level === "warn").length;
    process.stdout.write(
      failed === 0
        ? `\nready${warned === 0 ? "" : ` (${warned} warning(s))`}\n`
        : `\n${failed} problem(s)\n`,
    );
    return failed === 0 ? 0 : 1;
  }

  const [target, ...rest] = tail;
  if (command !== "run" || target === undefined) {
    process.stdout.write(USAGE);
    return command === undefined || command === "--help" ? 0 : 2;
  }

  const flags = parseFlags(rest);
  const fixtureDir = resolve(target);
  const projectId = flags["project"] ?? fixtureDir.split("/").at(-1) ?? "demo";
  const profileId = flags["profile"] ?? "base";
  const formatId = flags["format"] ?? "demo";
  const topic = flags["topic"] ?? (await readIfPresent(join(fixtureDir, "topic.txt"))) ?? projectId;
  // Optional reference material. Without it a local model invents history confidently.
  const sources = (await readIfPresent(join(fixtureDir, "sources.md"))) ?? "";

  const profile = await loadProfile(`profiles/${profileId}.yaml`);
  const format = await loadFormat(`formats/${formatId}.yaml`);

  // --run-id lets a supervisor name the run before the process starts, so it knows
  // which runs/<id>/run.log to follow without racing the child for the answer.
  const runId = flags["run-id"] ?? `run_${Date.now().toString(36)}`;
  const workDir = resolve("runs", runId);
  const artifactsDir = resolve("artifacts", projectId);
  await mkdir(workDir, { recursive: true });
  await mkdir(artifactsDir, { recursive: true });

  // The fixture provider reads relative to cwd; make the fixture dir findable.
  profile.providers["fixture"] = { fixtureDir, ...profile.providers["fixture"] };

  // Images attached to this run WIN over the profile's directory — see
  // fixture-assets.ts. Recorded below, once the log exists.
  const ownImages = withFixtureImages(profile.providers, fixtureDir);

  // Durable state lives beside the artifacts, never under runs/ — that directory is
  // disposable, and losing the manifest with it would throw away every cache hit.
  await mkdir("artifacts", { recursive: true });
  const db = createDb(join("artifacts", "manifest.db"));
  const started = Date.now();

  process.stdout.write(`avs run ${projectId}  profile=${profileId} format=${formatId} run=${runId}\n`);

  // Every event goes to disk. A 40-minute render that dies at minute 39 should leave
  // more than one manifest row, and a model's own stderr is the first thing you want.
  // Shared with `avs redo` so the two cannot drift: the supervisor follows both.
  const logPath = join(workDir, "run.log");
  const log = makeRunLog(workDir);

  // Into the LOG, not stdout: the supervisor spawns this child with stdout ignored,
  // so anything written there is lost — and swapping the image source silently
  // would be impossible to explain afterwards. The manifest records only a
  // params_hash, so without this line nothing says WHICH images a run used.
  if (ownImages) {
    const note = {
      kind: "stage:note" as const, stage: "image", unitId: "-",
      message: `using the images attached to this run: ${join(fixtureDir, "images")}`,
    };
    log.event(note);
    report(note);
  }

  const result = await runPipeline({
    db, profile, format, projectId, runId, workDir, artifactsDir,
    seed: Number(flags["seed"] ?? 0),
    topic, sources, targetMinutes: Number(flags["minutes"] ?? 1),
    fixtureDir,
    onEvent: (e) => { log.event(e); report(e); },
  });

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);

  // A terminal record, so the log says how the run ended rather than merely stopping.
  // Without it a reader cannot tell a finished run from a killed one, and a supervisor
  // rebuilding state after a restart would leave every stage spinning forever.
  const outputs = [...result.artifacts.values()]
    .flat()
    .map((a) => (a.out as { videoPath?: string } | null)?.videoPath)
    .filter((v): v is string => v !== undefined);
  log.end(result.failed.length > 0 ? "failed" : "done", outputs);
  await log.flush();

  if (result.failed.length > 0) {
    for (const f of result.failed) process.stderr.write(`  FAILED ${f.stage}/${f.unitId}: ${f.error}\n`);
    process.stderr.write(`  full event log: ${logPath}\n`);
    return 1;
  }

  const rendered = result.artifacts.get("render")?.[0];
  const out = (rendered?.out as { videoPath?: string } | null)?.videoPath;
  process.stdout.write(
    `\ndone in ${elapsed}s\n${out === undefined ? "(no render output)" : out}\nlog: ${logPath}\n`,
  );
  return 0;
}

function parseFlags(args: ReadonlyArray<string>): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    const value = args[i + 1];
    if (key?.startsWith("--") === true && value !== undefined) flags[key.slice(2)] = value;
  }
  return flags;
}

async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return (await readFile(path, "utf8")).trim();
  } catch {
    return undefined;
  }
}

process.exit(await main(process.argv.slice(2)));
