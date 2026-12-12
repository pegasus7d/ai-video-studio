import type { ShotFacts } from "@shared/edit-parse.ts";
import { namedShots } from "@shared/sub-shots.ts";

/**
 * The shot facts a parser — or a model — needs from a Timeline.
 *
 * Moved out of `api/edit-graph.ts` when `src/tools/` arrived: a tool may not import a
 * route (`tools-are-leaf-ward-of-api`), and the chat, the editor and now `propose_edit`
 * all need the same reading. Three readings of a Timeline that disagreed is exactly
 * the bug `timeline-read.ts` was created to end.
 */
export interface TimelineLike {
  segments: Array<{
    shots: Array<{ id: string; startMs: number; durationMs: number; assetId: string }>;
    captions: Array<{ text: string; startMs: number; endMs: number }>;
  }>;
  assets: Record<string, string>;
}

/** Shots with the caption words that fall inside them — what the parser needs. */
export function shotFacts(timeline: TimelineLike): ShotFacts[] {
  const seg = timeline.segments[0];
  if (seg === undefined) return [];
  return namedShots(seg.shots).map((s) => ({
    id: s.id,
    startMs: s.startMs,
    durationMs: s.durationMs,
    cues: seg.captions
      .filter((c) => c.startMs >= s.startMs && c.startMs < s.startMs + s.durationMs)
      .map((c) => c.text),
  }));
}
