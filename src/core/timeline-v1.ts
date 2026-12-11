import { z } from "zod";

/**
 * Timeline v1: stills, word cues, audio tracks. Unchanged since before IR v2 and still
 * what compose emits for every film — the `ir-compat` gate (ADR 0017) is that no field
 * here moves. The union and its parse live in `timeline.ts`; this file is split out only
 * so v2's shapes can reuse these without an import cycle.
 *
 * Parsing is STRICT: a field a renderer does not understand is a failure, not something
 * to ignore — silent tolerance is how a seam leaks.
 */

const ms = z.number().int().nonnegative();
const evenPx = z.number().int().positive().refine((n) => n % 2 === 0, "must be even (yuv420p)");

export const Canvas = z.strictObject({
  width: evenPx,
  height: evenPx,
  fps: z.number().positive(),
});

/** Normalised source rect. Ken Burns interpolates `from` -> `to` across the shot. */
export const KenBurnsRect = z
  .strictObject({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
  })
  .refine((r) => r.x + r.w <= 1 && r.y + r.h <= 1, "rect extends past the source frame");

export const Shot = z.strictObject({
  id: z.string().min(1),
  assetId: z.string().min(1),
  startMs: ms,
  durationMs: z.number().int().positive(),
  from: KenBurnsRect,
  to: KenBurnsRect,
});

export const CaptionCue = z
  .strictObject({ text: z.string().min(1), startMs: ms, endMs: ms })
  .refine((c) => c.endMs > c.startMs, "cue ends before it starts");

export const AudioTrack = z.strictObject({
  id: z.string().min(1),
  assetId: z.string().min(1),
  role: z.enum(["narration", "music", "sfx"]),
  startMs: ms,
  gainDb: z.number(),
});

export const Segment = z
  .strictObject({
    id: z.string().min(1),
    kind: z.enum(["intro", "body", "outro"]),
    startMs: ms,
    durationMs: z.number().int().positive(),
    shots: z.array(Shot),
    captions: z.array(CaptionCue),
  })
  .superRefine((seg, ctx) => {
    const shots = [...seg.shots].sort((a, b) => a.startMs - b.startMs);
    for (const [i, shot] of shots.entries()) {
      const end = shot.startMs + shot.durationMs;
      if (end > seg.durationMs) {
        ctx.addIssue({ code: "custom", message: `shot ${shot.id} runs past the end of segment ${seg.id}` });
      }
      const next = shots[i + 1];
      if (next && next.startMs < end) {
        ctx.addIssue({ code: "custom", message: `shots ${shot.id} and ${next.id} overlap` });
      }
    }
    for (const [i, cue] of seg.captions.entries()) {
      const prev = seg.captions[i - 1];
      if (prev && cue.startMs < prev.endMs) {
        ctx.addIssue({ code: "custom", message: `caption cues overlap or are out of order at index ${i}` });
      }
    }
  });

export const TimelineV1 = z
  .strictObject({
    version: z.literal(1),
    canvas: Canvas,
    /** assetId -> path, relative to the run workspace. */
    assets: z.record(z.string().min(1), z.string().min(1)),
    segments: z.array(Segment),
    audio: z.array(AudioTrack),
  })
  .superRefine((t, ctx) => {
    const known = new Set(Object.keys(t.assets));
    const miss = (id: string, where: string) =>
      ctx.addIssue({ code: "custom", message: `${where} references unknown asset ${id}` });

    for (const seg of t.segments) {
      for (const shot of seg.shots) if (!known.has(shot.assetId)) miss(shot.assetId, `shot ${shot.id}`);
    }
    for (const track of t.audio) {
      if (!known.has(track.assetId)) miss(track.assetId, `audio track ${track.id}`);
    }
  });

export type Canvas = z.infer<typeof Canvas>;
export type KenBurnsRect = z.infer<typeof KenBurnsRect>;
export type Shot = z.infer<typeof Shot>;
export type CaptionCue = z.infer<typeof CaptionCue>;
export type AudioTrack = z.infer<typeof AudioTrack>;
export type Segment = z.infer<typeof Segment>;
export type TimelineV1 = z.infer<typeof TimelineV1>;
