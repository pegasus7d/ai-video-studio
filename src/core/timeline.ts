import { z } from "zod";
import { Canvas, TimelineV1 } from "@core/timeline-v1.ts";
import { AudioTrackV2, SegmentV2, placedElements } from "@core/timeline-elements.ts";

/**
 * The renderer seam (ADR 0005, extended by ADR 0017). `compose` emits this; render
 * providers consume only this and know nothing about each other.
 *
 * A union on `version`, so no field of v1 moves: every persisted compose artifact is
 * v1 and still parses, and compose still emits v1 for every film it makes today. v2
 * is what a film needs once it has more than one picture at a time (see
 * timeline-elements.ts). A renderer takes either, asks `requirements()` what the film
 * needs, and refuses — naming what — anything it cannot draw.
 */
export * from "@core/timeline-v1.ts";

export const TimelineV2 = z
  .strictObject({
    version: z.literal(2),
    canvas: Canvas,
    /** assetId -> path, relative to the artifact store. */
    assets: z.record(z.string().min(1), z.string().min(1)),
    segments: z.array(SegmentV2),
    audio: z.array(AudioTrackV2),
  })
  .superRefine((t, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const known = new Set(Object.keys(t.assets));
    const need = (id: string, where: string) => { if (!known.has(id)) issue(`${where} references unknown asset ${id}`); };

    const placed = t.segments.flatMap(placedElements);
    for (const { element: e } of placed) {
      if (e.kind === "image" || e.kind === "video") need(e.assetId, `element ${e.id}`);
      if (e.kind === "block") for (const id of Object.values(e.tracks)) need(id, `block ${e.id}`);
    }
    for (const a of t.audio) need(a.assetId, `audio track ${a.id}`);

    // Linked audio: the sound of a video is a track that must sit exactly under it.
    // Checked here, not left to an edit op, so an edit that moves one and forgets
    // the other is refused by the parse — whoever made it.
    for (const { element: v, atMs } of placed) {
      if (v.kind !== "video" || !v.keepAudio) continue;
      const linked = t.audio.filter((a) => a.linkId === v.id);
      if (linked.length !== 1) { issue(`video ${v.id} keeps its audio, so exactly one source track must link to it`); continue; }
      const a = linked[0]!;
      if (a.startMs !== atMs || a.inMs !== v.inMs || a.outMs !== v.inMs + v.durationMs) {
        issue(`source track ${a.id} has drifted from video ${v.id}: it must start at ${atMs} and play ${v.inMs}–${v.inMs + v.durationMs}`);
      }
    }
    for (const a of t.audio) {
      if (a.linkId === undefined) continue;
      const v = placed.find((p) => p.element.id === a.linkId)?.element;
      if (v?.kind !== "video" || !v.keepAudio) issue(`source track ${a.id} links to ${a.linkId}, which is not a video keeping its audio`);
    }
  });

export const Timeline = z.discriminatedUnion("version", [TimelineV1, TimelineV2]);

export type TimelineV2 = z.infer<typeof TimelineV2>;
export type Timeline = z.infer<typeof Timeline>;

export function parseTimeline(value: unknown): Timeline {
  return Timeline.parse(value);
}
