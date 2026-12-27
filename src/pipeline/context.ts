import { join } from "node:path";
import { hashJson } from "@core/hash.ts";
import { } from "@core/manifest.ts";
import { putLlmCall } from "@core/llm-log.ts";
import { providersFor } from "@core/registry.ts";
import type { RunContext } from "@core/run-context.ts";
import type { Db } from "@core/db/client.ts";
import { paramsFor } from "@core/config/load.ts";
import { Edits } from "@core/edits.ts";
import type { AnimateLevel, Format, Profile } from "@core/config/profile.schema.ts";

/** What building a context needs, without dragging in the whole RunOptions. */
export interface ContextInput {
  readonly db: Db;
  readonly profile: Profile;
  readonly runId: string;
  readonly projectId: string;
  readonly format: Format;
  readonly workDir: string;
  readonly artifactsDir: string;
  readonly seed: number;
  readonly topic: string;
  readonly sources?: string;
  readonly targetMinutes: number;
  readonly edits?: Edits;
  readonly animate?: AnimateLevel;
  readonly fixtureDir?: string;
  readonly signal?: AbortSignal;
}

export interface ContextHooks {
  /** The stage currently executing, for labelling notes and recorded calls. */
  stage(): string;
  provider(): string;
  note(stage: string, unitId: string, message: string): void;
}

/**
 * The RunContext handed to every provider. It deliberately exposes no database: a
 * provider records an LLM exchange through `recordLlm` and the pipeline decides where
 * it goes.
 */
export function makeContext(opts: ContextInput, hooks: ContextHooks): RunContext {
  let seq = 0;
  return {
    runId: opts.runId,
    projectId: opts.projectId,
    formatId: opts.format.id,
    workDir: opts.workDir,
    artifactsDir: opts.artifactsDir,
    artifactPath: (stage, unitId, inputHash, ext) =>
      join(opts.artifactsDir, stage, `${unitId}-${inputHash.slice(0, 12)}.${ext}`),
    seed: opts.seed,
    signal: opts.signal ?? new AbortController().signal,
    request: {
      topic: opts.topic,
      targetMinutes: opts.targetMinutes,
      sources: opts.sources ?? "",
      language: opts.profile.language,
      edits: opts.edits ?? Edits.parse({}),
      animate: opts.animate ?? opts.profile.animate,
      captions: opts.edits?.showCaptions ?? opts.profile.captions,
      canvas: opts.format.canvas,
      fixtureDir: opts.fixtureDir ?? "",
    },
    providersFor,
    paramsFor: (providerId) => paramsFor(opts.profile, providerId),
    report: (unitId, message) => hooks.note(hooks.stage(), unitId, message),
    recordLlm: (call) => {
      putLlmCall(opts.db, {
        id: hashJson({ runId: opts.runId, seq, ...call }),
        runId: opts.runId, stage: hooks.stage(), unitId: call.unitId,
        providerId: hooks.provider(), model: call.model, purpose: call.purpose,
        seq: seq++, system: call.system ?? null, prompt: call.prompt,
        response: call.response, durationMs: call.durationMs, createdAt: new Date(),
      });
    },
  };
}
