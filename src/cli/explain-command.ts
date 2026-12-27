import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun, stageRunsFor } from "@core/manifest.ts";
import { llmCallsFor } from "@core/llm-log.ts";
import { runById } from "@core/manifest.ts";
import { captionsDrawn, timelineFromArtifact, type ComposeOut } from "@core/timeline-read.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { loudnessOf, probeFile } from "@shared/video-probe.ts";
import { explainRun, type RunFacts } from "@cli/explain.ts";

/**
 * `avs explain [--run <id>]` — why this film looks the way it does.
 *
 * Gathering only. The shaping is `explain.ts`, which is pure, so what a person reads
 * can be tested without a database.
 */
export async function explainCommand(flags: Record<string, string>): Promise<number> {
  const db = createDb(join("artifacts", "manifest.db"));
  const runId = flags["run"] ?? latestRun(db);
  if (runId === undefined) {
    process.stderr.write("no runs recorded yet\n");
    return 2;
  }

  const run = runById(db, runId);
  const used = artifactsUsedBy(db, runId);
  const checked = filmFindings(used.find((a) => a.stage === "compose")?.out as never);

  const render = used.find((a) => a.stage === "render");
  const videoPath = (render?.out as { videoPath?: string } | null)?.videoPath;
  let video: RunFacts["video"];
  if (videoPath !== undefined) {
    try {
      const p = await probeFile(videoPath);
      // Measured, not guessed. `audio ? dB peak` was the line this replaces, and a
      // question mark reads as a missing value in the FILE when it meant nobody looked.
      const heard = p.hasAudio ? await loudnessOf(videoPath) : undefined;
      video = {
        durationMs: p.durationMs, width: p.width, height: p.height,
        ...(heard?.peakDb === undefined ? {} : { peakDb: heard.peakDb }),
      };
    } catch {
      // A file the manifest knows about and ffprobe cannot read is itself worth
      // seeing: "no video" is the honest line, not a crash.
      video = undefined;
    }
  }

  process.stdout.write(explainRun({
    runId,
    topic: run?.topic ?? "(not recorded)",
    profileId: run?.profileId ?? "(not recorded)",
    // The brief's notes live in run.log rather than the manifest; what IS in the
    // manifest is the era's own call, which the list of calls below shows.
    notes: checked.notes,
    calls: llmCallsFor(db, runId).map((c) => ({
      stage: c.stage, purpose: c.purpose, model: c.model, durationMs: c.durationMs,
      instructionHash: c.instructionHash, promptHash: c.promptHash,
    })),
    stages: stageRunsFor(db, runId).map((s) => ({
      stage: s.stage, providerId: s.providerId,
      produced: s.produced, reused: s.reused, durationMs: s.durationMs,
      // The sidecar's own figure, from the unit rows rather than a stage column:
      // a stage's peak is the worst any of its units reached.
      ...(peakOf(used, s.stage) === undefined ? {} : { peakMemoryGB: peakOf(used, s.stage) }),
    })),
    findings: checked.findings,
    video,
  }));
  return 0;
}

/** The worst peak any unit of a stage reached, or nothing if none reported one. */
function peakOf(
  used: ReadonlyArray<{ stage: string; out: unknown }>, stage: string,
): number | undefined {
  const peaks = used
    .filter((a) => a.stage === stage)
    .map((a) => (a.out as { peakMemoryGB?: unknown } | null)?.peakMemoryGB)
    .filter((n): n is number => typeof n === "number");
  return peaks.length === 0 ? undefined : Math.max(...peaks);
}

/**
 * The timeline rules' findings, when the film can be read by them. They read v1; an
 * animated film (video elements) is not one, and reading it as one threw for every
 * animated film (quality plan 2, F9). Such a film is explained without them, and says so.
 */
export function filmFindings(out: ComposeOut | null | undefined): { findings: RunFacts["findings"]; notes: string[] } {
  let timeline: ReturnType<typeof timelineFromArtifact>;
  try {
    timeline = timelineFromArtifact(out);
  } catch (err) {
    return { findings: [], notes: [`film checks: an animated film is not checked here yet (${err instanceof Error ? err.message : String(err)})`] };
  }
  const findings = timeline === undefined ? [] : checkTimeline(timeline, captionsDrawn(out)).map((x) => ({ level: x.level, rule: x.rule, message: x.message }));
  return { findings, notes: [] };
}
