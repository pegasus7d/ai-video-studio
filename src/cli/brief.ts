import type { Profile } from "@core/config/profile.schema.ts";
import { applyBrief, applyNarration } from "@cli/apply-brief.ts";
import { applyEra } from "@cli/apply-era.ts";
import { applyMood, needsMood } from "@cli/apply-mood.ts";
import { eraFor, type RecordCall } from "@shared/era.ts";
import { moodFor } from "@shared/mood.ts";
import type { Db } from "@core/db/client.ts";
import { putLlmCall } from "@core/llm-log.ts";

/**
 * Everything a person's sentence decides, turned into provider params.
 *
 * One place, because every one of these must happen BEFORE anything is hashed: how
 * many images, which fixture images to use, and what century the film is set in.
 * Anything derived after that point is invisible to `paramsHash`, and two runs that
 * drew different centuries would be recorded as the same artifact.
 */
export interface Brief {
  readonly images: number;
  readonly fixtureDir: string;
  readonly topic: string;
  /** Given explicitly, nothing is asked. A person's answer beats a derived one. */
  readonly era?: string;
  /** Where the era call is written down. Without it the call is invisible. */
  readonly onCall?: RecordCall;
  /** `--language`, ISO 639-1; unset, a Devanagari narration makes the run Hindi. */
  readonly language?: string;
}

/** The small model every profile with an Ollama provider already has resident. */
const ERA_MODEL = "qwen2.5:7b-instruct";

/** The era steers image prompts only; a profile that writes none (footage) asks nothing. */
export const needsEra = (profile: Profile): boolean =>
  ["beats", "image"].some((stage) => (profile.route[stage]?.[0] ?? "none") !== "none");

export async function brief(profile: Profile, opts: Brief): Promise<string[]> {
  const notes = [...applyNarration(profile, opts.fixtureDir, opts.language), ...applyBrief(profile, { images: opts.images, fixtureDir: opts.fixtureDir })];
  if (needsMood(profile)) {
    const mood = await moodFor(opts.topic, opts.onCall);
    if (mood !== undefined) notes.push(applyMood(profile, mood));
  }
  if (!needsEra(profile)) return notes;

  // One short call. A film with no era is exactly today's behaviour, so this can
  // fail silently — `eraFor` returns "" for a dead daemon — without costing a run.
  const era = opts.era ?? await eraFor(opts.topic, ERA_MODEL, opts.onCall);
  const note = applyEra(profile, era);
  if (note !== undefined) notes.push(note);

  return notes;
}

/**
 * Write the brief's own model calls into the trace.
 *
 * Separate from `brief()` because the rows need a run that exists, and the brief
 * runs before `putRun`. Kept here rather than in the entry point so that everything
 * the brief does — including being explainable afterwards — is in one file.
 */
export function recordBriefCalls(
  db: Db, runId: string,
  calls: ReadonlyArray<Parameters<RecordCall>[0]>,
): void {
  for (const [seq, call] of calls.entries()) {
    putLlmCall(db, {
      id: `${runId}:brief:${seq}`,
      runId, stage: "brief", unitId: "-", seq, providerId: "cli/brief",
      purpose: call.purpose, model: call.model,
      system: call.system ?? "", prompt: call.prompt, response: call.response,
      durationMs: call.durationMs, createdAt: new Date(),
    });
  }
}
