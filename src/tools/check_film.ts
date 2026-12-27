import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { captionsDrawn, filmFromArtifact, isFootage, timelineFromArtifact } from "@core/timeline-read.ts";
import { downgrade, withoutCaptions } from "@core/timeline-upgrade.ts";
import { checkFootage, FOOTAGE_RULES } from "@shared/film-check/footage.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { checkTimeline, timelineRules } from "@shared/film-check/timeline.ts";
import { checkNarrator } from "@shared/film-check/narrator.ts";
import { Evidence, evidenceOf, FilmRule } from "@shared/film-check/rules.ts";
import { checkPixels } from "@shared/pixel-check/check.ts";
import { PIXEL_RULES } from "@shared/pixel-check/findings.ts";

/**
 * What is wrong with the film, as numbers.
 *
 * The progress measure for a director's loop: a pass that does not lower the counts
 * is a pass that achieved nothing, which is how the loop knows to stop rather than
 * deciding for itself that it is finished.
 */
export default defineTool({
  meta: {
    name: "check_film",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "Timing, pacing and legibility faults in a run's film, worst first.",
  },
  input: z.strictObject({
    run: z.string().optional().describe("Run id; omit for the most recent run."),
    source: z.enum(["timeline", "pixels"]).default("timeline")
      .describe("timeline: timing and pacing, instant. pixels: open the film in Chrome and audit what is drawn."),
  }),
  output: z.strictObject({
    runId: z.string(),
    findings: z.array(z.unknown()),
    counts: z.strictObject({
      P0: z.number(), P1: z.number(), P2: z.number(), info: z.number(),
    }),
    source: z.enum(["timeline", "pixels"]),
    /** Per rule: `not_run` is what this source cannot see, and is never a pass. */
    evidence: z.record(FilmRule, Evidence),
  }),
  run: async ({ run, source }, ctx) => {
    const dbPath = ctx.dbPath ?? MANIFEST;
    const db = createDb(dbPath);
    const runId = run ?? latestRun(db);
    if (runId === undefined) throw new Error("no runs recorded yet");

    const compose = artifactsUsedBy(db, runId).find((a) => a.stage === "compose");
    const film = filmFromArtifact(compose?.out as never);
    if (film === undefined) {
      throw new Error(`run ${runId}: no compose artifact — it never reached a timeline`);
    }
    if (isFootage(film) && source === "timeline") {
      const findings = checkFootage(film);
      const counts = { P0: 0, P1: 0, P2: 0, info: 0 };
      for (const f of findings) counts[f.level] += 1;
      return { runId, findings, counts, source, evidence: evidenceOf(FOOTAGE_RULES, findings) };
    }
    const drawn = captionsDrawn(compose?.out as never);
    // Blocks are laid over shots and leave the timing rules nothing to read (ADR 0022).
    const timeline = timelineFromArtifact(compose?.out as never) ?? downgrade(film);

    // The film's own assets live beside the manifest, as the renderer resolves them.
    const narrated = film.version === 2 && film.segments[0]?.overlays.some((e) => e.kind === "character") === true && drawn;
    const findings = source === "timeline" ? [...checkTimeline(timeline, drawn), ...(narrated ? checkNarrator(film) : [])]
      // The whole film: blocks are drawn text too, and a pixel check blind to them would pass them.
      : (await checkPixels(drawn ? film : withoutCaptions(film), {
        dir: mkdtempSync(join(tmpdir(), "avs-pixels-")),
        assetBase: `file://${resolve(dirname(dbPath))}`,
      })).findings;
    const counts = { P0: 0, P1: 0, P2: 0, info: 0 };
    for (const f of findings) counts[f.level] += 1;
    return { runId, findings, counts, source,
      evidence: evidenceOf(source === "timeline"
        ? [...timelineRules(drawn), ...(narrated ? ["caption_over_narrator" as const] : [])] : PIXEL_RULES, findings) };
  },
});
