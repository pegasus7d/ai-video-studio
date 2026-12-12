import { TITLE_AS, type Edits } from "@core/edits.ts";
import { loadBlocks } from "@core/block.ts";
import { TimelineV2, type Timeline } from "@core/timeline.ts";
import type { Element } from "@core/timeline-elements.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import { namedShots } from "@shared/sub-shots.ts";

/**
 * Folded block ops onto a composed film (ADR 0022): the last step of compose.
 *
 * After the cursor, not inside it: an overlay does not move a shot or a word, it sits
 * above them. A film with no block op comes back as the very v1 it was, so its
 * `artifactId` is what it always was (`ir-compat`). Stale ops — a title for a shot
 * since cut, an overlay past the end of a film since shortened — cost their own
 * effect and nothing else, as every other edit does.
 */
const FULL = { x: 0, y: 0, w: 1, h: 1 };
const Z = 10;

export function withBlocks(t: Timeline, edits: Edits | undefined): Timeline {
  const seg = t.segments[0];
  if (seg === undefined || (edits?.overlays === undefined && edits?.titles === undefined)) return t;
  const endMs = seg.durationMs;
  const els: Element[] = [];

  for (const [i, o] of (edits.overlays ?? []).entries()) {
    const startMs = Math.round(o.at * 1000);
    if (startMs >= endMs) continue;
    els.push({ id: `overlay-${i}`, kind: "block", blockId: o.block, params: o.params, sync: {}, tracks: {},
      startMs, durationMs: Math.min(Math.round(o.seconds * 1000), endMs - startMs), z: Z, frame: FULL, motion: [] });
  }

  const titles = Object.entries(edits.titles ?? {});
  const blocks = titles.length > 0 ? loadBlocks() : new Map();
  for (const [shotId, title] of titles) {
    const shot = namedShots<{ id: string; startMs: number; durationMs: number }>(seg.shots).find((s) => s.id === shotId);
    if (shot === undefined) continue;
    const maxMs = Math.round((blocks.get(title.as)?.manifest.duration.max ?? Infinity) * 1000);
    els.push({ id: `title-${shotId}`, kind: "block", blockId: title.as, params: { [TITLE_AS[title.as]]: title.text },
      sync: {}, tracks: {}, startMs: shot.startMs, durationMs: Math.min(shot.durationMs, maxMs), z: Z + 1, frame: FULL, motion: [] });
  }

  if (els.length === 0) return t;
  const v2 = upgrade(t);
  return TimelineV2.parse({ ...v2, segments: v2.segments.map((s, i) => (i === 0 ? { ...s, overlays: [...s.overlays, ...els] } : s)) });
}
