import { allStages } from "@core/registry.ts";
import { topoSort } from "@pipeline/topo.ts";
import { createDb } from "@core/db/client.ts";
import { runById } from "@core/manifest.ts";
import { foldLog } from "@core/edits.ts";
import { budgetOf, MANIFEST, type RunRequest, type ToolContext } from "@core/tool.ts";
import type { SpawnOptions } from "@api/spawn-run.ts";
import { spawnRun } from "@api/spawn-run.ts";
import { submitEdit } from "@api/submit-edit.ts";
import * as live from "@api/live.ts";

/**
 * The server's half of a tool call.
 *
 * A tool says WHAT film it wants. This says how work starts here: the fixture dir,
 * the stage list, and the things only one request knows — the conversation whose
 * attachments the run should take, and any profile the caller named explicitly.
 *
 * Keeping that split is what lets one `generate` tool be driven by the chat, by the
 * CLI and later by a director, without teaching the tool about any of them.
 */
export interface ContextOptions {
  readonly caller: string;
  readonly threadId?: string;
  readonly attachments?: ReadonlyArray<string>;
  /** An explicit profile from the request body, which beats the tool's choice. */
  readonly profileId?: string;
  readonly formatId?: string;
  readonly minutes?: number;
  readonly sources?: string;
  /** A painted film's bible, from the attached pictures, and its quality (ADR 0043). */
  readonly series?: string;
  readonly quality?: "preview" | "final";
  /**
   * How many minutes-costing calls this caller may make. One for a person in the
   * chat box: a message means a render, not a session. A director gets its own,
   * still bounded — the budget is what stops a loop, so it is never unlimited.
   */
  readonly budget?: number;
  /** The manifest a run is looked up in; a temp file in tests. */
  readonly dbPath?: string;
  /** Injected in tests; the real one spawns a detached child. */
  readonly spawnWith?: (opts: SpawnOptions) => void;
  /** Injected in tests; the real one folds the edit path and re-renders. */
  readonly submitWith?: (
    fromRun: string, edits: unknown, atNode?: string,
  ) => Promise<{ status: number; body: Record<string, unknown> }>;
}

export function contextFor(opts: ContextOptions): ToolContext {
  const start = opts.spawnWith ?? spawnRun;
  const submit = opts.submitWith ?? submitEdit;
  return {
    caller: opts.caller,
    busy: () => live.list().some((r) => r.status === "running"),
    budget: budgetOf(opts.budget ?? 1),
    spawn: async (req: RunRequest): Promise<string> => {
      // Re-rendering is not "spawn with different flags": the server folds the edit
      // path itself, so a caller cannot submit a document matching no history, and
      // the run row records which point of the graph produced the video.
      if (req.kind === "render") {
        if (req.fromRun === undefined) throw new Error("render needs a run to render");
        const { status, body } = await submit(req.fromRun, {}, req.atNode);
        if (status !== 202) throw new Error(String(body["error"] ?? `render refused (${status})`));
        return String(body["runId"]);
      }

      const runId = `run_${Date.now().toString(36)}`;
      // Measuring footage is the same film again under `track`: its clips, its
      // project (so ingest, compose and render are cache hits), the analysis added.
      if (req.kind === "analyze") {
        const prior = req.fromRun === undefined ? undefined : runById(createDb(opts.dbPath ?? MANIFEST), req.fromRun);
        if (prior === undefined) throw new Error(`no run ${req.fromRun ?? ""} to analyze`);
        start({
          runId, profileId: "track", projectId: prior.projectId, formatId: prior.formatId,
          fixtureDir: prior.fixtureDir, minutes: prior.targetMinutes,
          stages: topoSort(allStages()).map((s) => s.kind),
        });
        return runId;
      }
      start({
        runId,
        projectId: req.fromRun ?? runId,
        profileId: opts.profileId ?? req.profileId ?? "hybrid-fast",
        formatId: opts.formatId ?? req.formatId ?? "auto",
        fixtureDir: "fixtures/demo",
        minutes: opts.minutes ?? req.minutes ?? 4,
        stages: topoSort(allStages()).map((s) => s.kind),
        ...(req.images === undefined ? {} : { images: req.images }),
        ...(req.animate === undefined ? {} : { animate: req.animate }),
        ...(req.captions === undefined ? {} : { edits: foldLog([{ op: "captions", show: req.captions }]) }),
        ...(req.language === undefined ? {} : { language: req.language }),
        ...(req.narration === undefined ? {} : { narration: req.narration }),
        ...(req.topic === undefined ? {} : { topic: req.topic }),
        ...(opts.sources ?? req.sources === undefined
          ? {} : { sources: opts.sources ?? req.sources }),
        ...(opts.series === undefined ? {} : { series: opts.series }),
        ...(opts.quality === undefined ? {} : { quality: opts.quality }),
        ...(opts.threadId === undefined
          ? {}
          : { threadId: opts.threadId, attachments: opts.attachments ?? [] }),
      });
      return runId;
    },
  };
}
