import { spawn } from "node:child_process";
import { mkdirSync, openSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createDb } from "@core/db/client.ts";
import { writeFixtureSync } from "@api/fixture-dir.ts";
import { copyUploadsInto } from "@api/upload-store.ts";
import { follow } from "@api/supervise.ts";
import * as live from "@api/live.ts";
import type { AnimateLevel } from "@core/config/profile.schema.ts";
import type { Edits } from "@core/edits.ts";
import { ORDER_FILE } from "@shared/footage-format.ts";

/**
 * Start the pipeline as a CHILD PROCESS.
 *
 * It used to run inside the server, so restarting the server to pick up a UI
 * change killed whatever was rendering — a fifteen-minute run was lost that way.
 * The CLI already writes every event to runs/<id>/run.log as JSONL, which makes
 * the log the interface: the child owns the work, the server only reads. A
 * restart now costs nothing, and state is rebuilt from the same logs on boot.
 *
 * Split from `supervise.ts` at the 200-line budget. Starting a render is a
 * one-shot act; watching one is a loop that outlives it.
 */
export interface SpawnOptions {
  runId: string;
  profileId: string;
  formatId: string;
  projectId: string;
  fixtureDir: string;
  minutes: number;
  /** How many images the person asked for; one beat each. */
  images?: number;
  stages: ReadonlyArray<string>;
  /** A typed topic, written to a fixture dir before the child starts. */
  topic?: string;
  /** Reference notes for grounding; without them a local model invents history. */
  sources?: string;
  /**
   * The conversation whose attachments this run should use. Files are COPIED into
   * the run's own fixture, so a finished run does not change meaning because
   * someone detached a photograph afterwards.
   */
  threadId?: string;
  /**
   * The files the MESSAGE carried, by name. Attachments are consumed on send, so
   * a run takes those rather than everything ever attached to the conversation.
   */
  attachments?: ReadonlyArray<string>;
  /** The animate level the person said (ADR 0027); absent means the profile's. */
  animate?: AnimateLevel;
  /** ISO 639-1, passed as `--language`; absent means the profile's (ADR 0032). */
  language?: string;
  /** The person's own narration, written into the fixture as `narration.txt`. */
  narration?: string;
  /** A painted film's own bible and quality (ADR 0043), written into the fixture too. */
  series?: string;
  quality?: "preview" | "final";
  /** A joined film's clips, by name, in film order (ADR 0023); written beside them for `ingest`. */
  clipOrder?: ReadonlyArray<string>;
  /** Edits the first render already carries: a crossfade asked for with the clips, or a reshaped film's own. */
  edits?: Edits;
}

/** The child's argv: pure, so a test can read it without starting a render. */
export function argvForRun(opts: SpawnOptions, fixtureDir: string, editsPath?: string): string[] {
  return [
    "run", "src/cli/index.ts", "run", fixtureDir,
    "--profile", opts.profileId,
    "--format", opts.formatId,
    "--project", opts.projectId,
    "--minutes", String(opts.minutes),
    ...(opts.images === undefined ? [] : ["--images", String(opts.images)]),
    ...(opts.animate === undefined ? [] : ["--animate", opts.animate]),
    ...(opts.language === undefined ? [] : ["--language", opts.language]),
    ...(editsPath === undefined ? [] : ["--edits", editsPath]),
    "--run-id", opts.runId,
  ];
}

/** What the child will read, on disk before it starts: its fixture, and any edits it renders with. */
export function prepareFixture(opts: SpawnOptions): { fixtureDir: string; editsPath?: string } {
  mkdirSync(resolve("runs", opts.runId), { recursive: true });
  // A typed topic becomes this run's own fixture dir, which the child then reads as
  // any other. The alternative — a second channel for topic and sources — would mean
  // two ways to say the same thing and one of them eventually rotting.
  let fixtureDir = opts.fixtureDir;
  if (opts.topic !== undefined) {
    fixtureDir = join(resolve("runs", opts.runId), "fixture");
    writeFixtureSync(fixtureDir, {
      topic: opts.topic,
      ...(opts.sources === undefined ? {} : { sources: opts.sources }),
      ...(opts.narration === undefined ? {} : { narration: opts.narration }),
      ...(opts.series === undefined ? {} : { series: opts.series }),
      ...(opts.quality === undefined ? {} : { quality: opts.quality }),
    });
    // Attached faces, music and clips travel with the run. The CLI then points the
    // image providers at this directory, so an uploaded face beats the profile's
    // default folder — which is the whole reason uploads exist.
    if (opts.threadId !== undefined) {
      copyUploadsInto(
        createDb(join("artifacts", "manifest.db")), "uploads", opts.threadId, fixtureDir,
        opts.attachments,
      );
    }
    if (opts.clipOrder !== undefined) {
      mkdirSync(join(fixtureDir, "video"), { recursive: true });
      writeFileSync(join(fixtureDir, "video", ORDER_FILE), `${opts.clipOrder.join("\n")}\n`);
    }
  }
  if (opts.edits === undefined) return { fixtureDir };
  const editsPath = join(resolve("runs", opts.runId), "edits.json");
  writeFileSync(editsPath, JSON.stringify(opts.edits));
  return { fixtureDir, editsPath };
}

export function spawnRun(opts: SpawnOptions): void {
  live.begin(opts.runId, opts.stages);
  const { fixtureDir, editsPath } = prepareFixture(opts);
  const child = spawn(
    "bun",
    argvForRun(opts, fixtureDir, editsPath),
    // detached + unref: the render outlives the server. That is the entire point.
    // stderr goes to a file rather than /dev/null: a child that dies before it can
    // write its own run.log otherwise leaves NOTHING, and the only symptom is a run
    // that never starts. That happened.
    {
      cwd: process.cwd(), detached: true,
      stdio: ["ignore", "ignore", openSync(join(resolve("runs", opts.runId), "spawn.err"), "a")],
    },
  );
  child.unref();
  void follow(opts.runId);
}

