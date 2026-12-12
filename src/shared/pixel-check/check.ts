import { join } from "node:path";
import type { Timeline } from "@core/timeline.ts";
import { openComposition } from "@shared/browser-page.ts";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import type { FilmFinding } from "@shared/film-check/rules.ts";
import { sampleAt } from "@shared/pixel-check/audit.ts";
import { pixelFindings, type PixelSample } from "@shared/pixel-check/findings.ts";

/**
 * `check_film --source pixels`: open the film's own composition in Chrome and audit
 * what it draws at a handful of moments.
 *
 * When: a quarter, half and three quarters into every caption line (the text a
 * person reads, three times, so a held fault is seen at least twice), and the same
 * three points of every shot (so a shot with nothing drawn is seen held, not once), and
 * of every overlay. ponytail: sparse on purpose; a 20-minute film is ~4 samples a line.
 */
export function sampleTimes(t: Timeline): number[] {
  const seg = t.segments[0];
  if (seg === undefined) return [];
  const cues = Array.isArray(seg.captions) ? seg.captions : seg.captions.cues; // v1 list or v2 track
  const lines = groupIntoLines(cues, {});
  const at = [
    ...lines.flatMap((l) => [0.25, 0.5, 0.75].map((f) => l.startMs + f * (l.endMs - l.startMs))),
    ...seg.shots.flatMap((s) => [0.25, 0.5, 0.75].map((f) => s.startMs + f * s.durationMs)),
    // Overlays (a block's text) are seen held too, whether or not a caption is up.
    ...("overlays" in seg ? seg.overlays : []).flatMap((e) => [0.25, 0.5, 0.75].map((f) => seg.startMs + e.startMs + f * e.durationMs)),
  ].map(Math.round);
  return [...new Set(at)].sort((a, b) => a - b);
}

export interface PixelOptions {
  /** Where the composition is written. */
  readonly dir: string;
  /** Prefix assets resolve against; defaults to the composition dir itself. */
  readonly assetBase?: string;
  /** Change the HTML before it is opened — how the `pixels` corpus seeds its faults. */
  readonly patch?: (html: string) => string;
  readonly times?: ReadonlyArray<number>;
}

export async function checkPixels(t: Timeline, opts: PixelOptions): Promise<{
  findings: FilmFinding[]; samples: PixelSample[]; page: string;
}> {
  const { page } = await stageComposition(join(opts.dir, "composition"), t,
    opts.assetBase ?? `file://${opts.dir}`, opts.patch);
  const browser = await openComposition({
    url: `file://${page}`, width: t.canvas.width, height: t.canvas.height,
  });
  const samples: PixelSample[] = [];
  try {
    for (const at of opts.times ?? sampleTimes(t)) samples.push(await sampleAt(browser, at));
  } finally {
    await browser.close();
  }
  return { findings: pixelFindings(samples, t.canvas), samples, page };
}
