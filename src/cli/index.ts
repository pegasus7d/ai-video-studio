#!/usr/bin/env bun
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadFormat, loadProfile, loadRecipe } from "@core/config/load.ts";
import { atClipRate, defaultFormat } from "@shared/footage-format.ts";
import { runPipeline } from "@pipeline/run.ts";
import { makeRunLog } from "@cli/run-log.ts";
import { diagnose, fetchWeights } from "@cli/doctor.ts";
import { trace } from "@cli/trace.ts";
import { agentVerb } from "@cli/agent-verbs.ts";
import { traceTools } from "@cli/trace-tools.ts";
import { diffPromptsCommand } from "@cli/diff-command.ts";
import { checkFilmCommand } from "@cli/check-film-command.ts";
import { redoCommand } from "@cli/redo-command.ts";
import { characterCommand } from "@cli/character-command.ts";
import { workflowCommand } from "@cli/recipe-command.ts";
import { USAGE } from "@cli/usage.ts";
import { parseFlags } from "@cli/flags.ts";
import { animateFlag } from "@cli/animate-flag.ts";
import { editsFlag } from "@cli/edits-flag.ts";
import { brief, recordBriefCalls } from "@cli/brief.ts";
import { report } from "@cli/report.ts";

async function main(argv: string[]): Promise<number> {
  const [command, ...tail] = argv;

  if (command === "redo") return redoCommand(tail, parseFlags, report);
  if (command === "check-film") return checkFilmCommand(parseFlags(tail));
  if (command === "character") return characterCommand(tail);
  const agent = await agentVerb(command, tail) ?? await workflowCommand(command, tail, main); // `recipe` and `graph` (ADR 0045)
  if (agent !== undefined) return agent;

  if (command === "diff-prompts") return diffPromptsCommand(parseFlags(tail));

  if (command === "trace") {
    // No hand-filtering of bare flags any more: parseFlags understands them.
    const [flags, db] = [parseFlags(tail), createDb(join("artifacts", "manifest.db"))];
    if (flags["tools"] !== undefined) {
      const turnId = flags["turn"];
      if (turnId === undefined) {
        process.stderr.write("usage: avs trace --tools --turn <id>\n");
        return 2;
      }
      const out = traceTools(db, { turnId, json: flags["json"] !== undefined });
      process.stdout.write(out.text);
      return out.found ? 0 : 1;
    }
    const { text, found } = trace(db, {
      ...(flags["run"] === undefined ? {} : { runId: flags["run"] }),
      ...(flags["project"] === undefined ? {} : { projectId: flags["project"] }),
      ...(flags["stage"] === undefined ? {} : { stage: flags["stage"] }),
      ...(flags["unit"] === undefined ? {} : { unitId: flags["unit"] }),
      failedOnly: flags["failed"] !== undefined,
      json: flags["json"] !== undefined,
      llm: flags["llm"] !== undefined,
      full: flags["full"] !== undefined,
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
  const formatId = await defaultFormat(fixtureDir, flags["format"], flags["format"] === "auto" ? "long" : "demo");
  const topic = flags["topic"] ?? (await readIfPresent(join(fixtureDir, "topic.txt"))) ?? projectId;
  // Optional reference material. Without it a local model invents history confidently.
  const sources = (await readIfPresent(join(fixtureDir, "sources.md"))) ?? "";

  const profile = await loadRecipe(profileId);
  const format = await atClipRate(await loadFormat(`formats/${formatId}.yaml`), fixtureDir);
  const animate = animateFlag(flags["animate"]);
  if (!animate.ok) { process.stderr.write(`${animate.error}\n`); return 2; }
  const edited = await editsFlag(flags["edits"]);
  if (!edited.ok) { process.stderr.write(`${edited.error}\n`); return 2; }

  // --run-id lets a supervisor name the run before the process starts, so it knows
  // which runs/<id>/run.log to follow without racing the child for the answer.
  const runId = flags["run-id"] ?? `run_${Date.now().toString(36)}`;
  const workDir = resolve("runs", runId);
  const artifactsDir = resolve("artifacts", projectId);
  await mkdir(workDir, { recursive: true });
  await mkdir(artifactsDir, { recursive: true });

  // The fixture provider reads relative to cwd; make the fixture dir findable.
  profile.providers["fixture"] = { fixtureDir, ...profile.providers["fixture"] };

  // Recorded as any other call. The era decides the style of every image, and a
  // trace that omitted it would report three calls for a run that made four.
  const earlyCalls: Array<Parameters<NonNullable<Parameters<typeof brief>[1]["onCall"]>>[0]> = [];
  const briefNotes = await brief(profile, {
    images: Number(flags["images"] ?? 0), fixtureDir, topic, keep: workDir,
    onCall: (c) => earlyCalls.push(c),
    ...(flags["era"] === undefined ? {} : { era: flags["era"] }), ...(flags["language"] === undefined ? {} : { language: flags["language"] }),
  });

  // Durable state lives beside the artifacts, never under runs/ — that directory is
  // disposable, and losing the manifest with it would throw away every cache hit.
  await mkdir("artifacts", { recursive: true });
  const db = createDb(join("artifacts", "manifest.db"));
  const started = Date.now();

  process.stdout.write(`avs run ${projectId}  profile=${profileId} format=${formatId} animate=${animate.level ?? profile.animate} run=${runId}\n`);

  // Every event goes to disk. A 40-minute render that dies at minute 39 should leave
  // more than one manifest row, and a model's own stderr is the first thing you want.
  // Shared with `avs redo` so the two cannot drift: the supervisor follows both.
  const logPath = join(workDir, "run.log");
  const log = makeRunLog(workDir);

  // Into the LOG, not stdout: the supervisor spawns this child with stdout
  // ignored, so anything written there is lost — and a decision that changes
  // what the video looks like must be explainable afterwards. The manifest
  // records only a params hash.
  for (const message of briefNotes) {
    const note = { kind: "stage:note" as const, stage: "script", unitId: "-", message };
    log.event(note);
    report(note);
  }

  // After putRun, which the pipeline does: a call row needs its run to exist.
  recordBriefCalls(db, runId, earlyCalls);

  const result = await runPipeline({
    db, profile, format, projectId, runId, workDir, artifactsDir,
    seed: Number(flags["seed"] ?? 0),
    topic, sources, targetMinutes: Number(flags["minutes"] ?? 1),
    fixtureDir, edits: edited.edits, ...(animate.level === undefined ? {} : { animate: animate.level }),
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

async function readIfPresent(path: string): Promise<string | undefined> {
  try {
    return (await readFile(path, "utf8")).trim();
  } catch {
    return undefined;
  }
}

process.exit(await main(process.argv.slice(2)));
