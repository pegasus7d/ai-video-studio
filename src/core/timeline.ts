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

/**
 * What a time-based source IS (plan 07 §4.4, S7): its length, whether it has sound and,
 * once transcribed, its words in source time. On the film so that a clip edit can be
 * checked — an overrun, a cut inside a word — from the Timeline alone.
 */
export const Word = z.strictObject({ word: z.string().min(1), startMs: z.number().int().nonnegative(), endMs: z.number().int().nonnegative() });
/** How far a clip's sound may start or stop from its picture. */
const MAX_LEAD_MS = 1000;
const Stretch = z.strictObject({ startMs: z.number().int().nonnegative(), endMs: z.number().int().positive() });
/** What was heard and seen in a clip when it was ingested. Each is absent when there is none. */
export const Measured = z.strictObject({
  /** Integrated loudness. */
  lufs: z.number().optional(),
  /** The loudest stretch of voice (`speechSpan`). */
  speech: Stretch.optional(),
  /** From the first thing that moves or is heard to the last. */
  live: Stretch.optional(),
  /** Every stretch with nothing to hear beside the clip's own loudness (`quietIn`). */
  quiet: z.array(Stretch).optional(),
  /** Words that can be read in the picture: a clip that shows its own is not captioned over. */
  written: z.array(z.string()).optional(),
});
export const Source = z.strictObject({
  /** The file it was supplied as: what a person calls it. */
  name: z.string().min(1).optional(),
  durationMs: z.number().int().positive(),
  hasAudio: z.boolean(),
  words: z.array(Word).optional(),
  measured: Measured.optional(),
});

export const TimelineV2 = z
  .strictObject({
    version: z.literal(2),
    canvas: Canvas,
    /** assetId -> path, relative to the artifact store. */
    assets: z.record(z.string().min(1), z.string().min(1)),
    segments: z.array(SegmentV2),
    audio: z.array(AudioTrackV2),
    /** assetId -> what it is. Optional: only footage films carry it. */
    sources: z.record(z.string().min(1), Source).optional(),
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
    for (const { element: e } of placed) {
      const src = e.kind === "video" ? t.sources?.[e.assetId] : undefined;
      // 2 ms: a film duration is rounded from span / rate.
      if (e.kind === "video" && src !== undefined && e.inMs + e.durationMs * e.rate > src.durationMs + 2) {
        issue(`video ${e.id} plays past the end of ${e.assetId} (${src.durationMs} ms)`);
      }
    }

    // Linked audio: the sound of a video is a track that must sit exactly under it.
    // Checked here, not left to an edit op, so an edit that moves one and forgets
    // the other is refused by the parse — whoever made it.
    for (const { element: v, atMs } of placed) {
      if (v.kind !== "video" || !v.keepAudio) continue;
      const linked = t.audio.filter((a) => a.linkId === v.id);
      if (linked.length !== 1) { issue(`video ${v.id} keeps its audio, so exactly one source track must link to it`); continue; }
      const a = linked[0]!;
      const end = v.inMs + v.durationMs;
      // It may start or stop a little before or after its picture (ADR 0046), never slide against it: lips.
      const near = (was: number, is: number | undefined) => is !== undefined && Math.abs(is - was) <= MAX_LEAD_MS;
      if (a.startMs - a.inMs !== atMs - v.inMs || !near(v.inMs, a.inMs) || !near(end, a.outMs)) {
        issue(`source track ${a.id} has drifted from video ${v.id}: it must start at ${atMs} and play ${v.inMs}–${end}`);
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
export type Source = z.infer<typeof Source>;
export type Measured = z.infer<typeof Measured>;
export type Word = z.infer<typeof Word>;
export type Timeline = z.infer<typeof Timeline>;

export function parseTimeline(value: unknown): Timeline {
  return Timeline.parse(value);
}
