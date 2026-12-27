import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Profile } from "@core/config/profile.schema.ts";
import { applyBrief, applyNarration } from "@cli/apply-brief.ts";
import { applyEra } from "@cli/apply-era.ts";
import { applyMood, needsMood } from "@cli/apply-mood.ts";
import { BRAIN_MODEL } from "@shared/brain.ts";
import { eraFor, type RecordCall } from "@shared/era.ts";
import { moodFor, type Mood } from "@shared/mood.ts";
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
  /** A mood already decided; null when the model had none. Given, nothing is asked. */
  readonly mood?: Mood | null;
  /** The run's `runs/<id>/`: what was decided is kept there, for `replayBrief`. */
  readonly keep?: string;
}

const KEPT = "brief.json";

/**
 * What run `from` was told, on the profile again, so a redo is the same film: its narration,
 * its count of images, its era and mood, with no model asked twice. A run from before this was
 * kept has only its files to go by, so its era is not known and its beats are written again.
 */
export function replayBrief(profile: Profile, from: string, o: { fixtureDir: string; topic: string; keep: string }): Promise<string[]> {
  const file = join(from, KEPT);
  const told = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Pick<Brief, "images" | "language" | "era" | "mood"> : { images: 0, era: "", mood: null };
  return brief(profile, { ...told, ...o });
}

/** Only the shot designer takes an era (`applyEra`): for any other profile the brain would load for an answer nothing reads. */
export const needsEra = (profile: Profile): boolean => profile.route["beats"]?.includes("ollama/qwen-beats") ?? false;

export async function brief(profile: Profile, opts: Brief): Promise<string[]> {
  const notes = [...applyNarration(profile, opts.fixtureDir, opts.language), ...applyBrief(profile, { images: opts.images, fixtureDir: opts.fixtureDir })];
  let { mood, era } = opts;
  if (needsMood(profile)) {
    mood = mood === undefined ? await moodFor(opts.topic, opts.onCall) ?? null : mood;
    if (mood !== null) notes.push(applyMood(profile, mood));
  }
  // One short call. A film with no era is exactly today's behaviour, so this can
  // fail silently — `eraFor` returns "" for a dead daemon — without costing a run.
  if (needsEra(profile)) {
    era ??= await eraFor(opts.topic, BRAIN_MODEL, opts.onCall);
    const note = applyEra(profile, era);
    if (note !== undefined) notes.push(note);
  }
  if (opts.keep !== undefined) writeFileSync(join(opts.keep, KEPT), JSON.stringify({ images: opts.images, language: opts.language, era, mood }));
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
