import { z } from "zod";
import { AudioTrack, CaptionCue, KenBurnsRect } from "@core/timeline-v1.ts";
import { characterFields } from "@core/timeline-character.ts";

/**
 * Timeline v2's parts (ADR 0017; plan 02 §3, amended by plan 07 §4.0 F-ir).
 *
 * A segment is a BASE TRACK of shots that abut, and overlap only under a transition — the invariant the
 * compose cursor, the shot catalogue and every edit depend on to keep narration and
 * cues aligned — plus OVERLAYS with absolute times above it, for the things that
 * span shots (a picture-in-picture, a title over a seam). A model fills these typed
 * values; it never writes HTML or coordinates beyond a normalised frame.
 *
 * Shapes were read against OpenTimelineIO's model (Apache-2.0; read, not depended
 * on): its Clip/Gap/Transition-on-a-Track is the same "transition lives on the
 * boundary, items never overlap" decision, and its linked media reference is what
 * `linkId` is. Its free multi-track Stack is what `overlays` deliberately is not.
 */
const ms = z.number().int().nonnegative(), positiveMs = z.number().int().positive();
const unit = z.number().min(0).max(1);

/** Placement on the canvas, normalised. Full frame is {0,0,1,1}. */
export const ElementFrame = z
  .strictObject({ x: unit, y: unit, w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) })
  .refine((r) => r.x + r.w <= 1.000001 && r.y + r.h <= 1.000001, "frame extends past the canvas");

export const Ease = z.enum(["none", "power2.out", "power4.out", "expo.out", "power2.inOut", "power3.in", "back.out"]);

/** One property moving over a window, relative to the ELEMENT's own start. */
export const Tween = z.strictObject({
  property: z.enum(["scale", "x", "y", "opacity", "blur", "rotate"]),
  from: z.number(), to: z.number(),
  startMs: ms, durationMs: positiveMs,
  ease: Ease.default("none"),
});

const base = {
  id: z.string().min(1),
  /** In a shot: relative to the shot's start. In `overlays`: relative to the segment's. */
  startMs: ms, durationMs: positiveMs,
  z: z.number().int().min(0).max(99),
  frame: ElementFrame,
  motion: z.array(Tween).max(8).default([]),
};
const fit = z.enum(["cover", "contain", "blur"]).default("cover");

/** Ken Burns as a rect pair: the one motion ffmpeg can also draw (on a video too, in the browser: i2v #8). */
const kenBurns = z.strictObject({ from: KenBurnsRect, to: KenBurnsRect }).optional();
export const ImageElement = z.strictObject({
  ...base, kind: z.literal("image"), assetId: z.string().min(1), fit, kenBurns,
});

// ponytail: no `style` name yet — compositions/styles/ does not exist; S5 adds it with the blocks.
export const TextElement = z.strictObject({
  ...base, kind: z.literal("text"),
  text: z.string().min(1).max(200),
  role: z.enum(["title", "subtitle", "lowerThird", "label"]),
  entrance: z.enum(["none", "fade", "blurIn"]).default("none"),
  exit: z.enum(["none", "fade"]).default("none"),
});

export const SolidElement = z.strictObject({
  ...base, kind: z.literal("solid"), color: z.string().regex(/^#[0-9a-f]{6}$/iu), opacity: unit.default(1),
});

export const VideoElement = z
  .strictObject({
    ...base, kind: z.literal("video"), assetId: z.string().min(1),
    /** Where in the source this element's first frame is. */
    inMs: ms.default(0),
    rate: z.number().min(0.25).max(4).default(1),
    fit,
    /** True: an `AudioTrackV2` with role "source" and `linkId` = this id carries its sound. */
    keepAudio: z.boolean().default(false),
    /** A grey mask video (a `matte` artifact) the picture is drawn through: the person of the matte sandwich (ADR 0025). */
    matte: z.string().min(1).optional(),
    /** A clip shorter than the element starts over rather than holding its last frame (a cinemagraph, ADR 0030). */
    loop: z.boolean().optional(), kenBurns,
  })
  // ponytail: kept audio plays at 1x; atempo-matched audio when a slow-mo edit wants sound.
  .refine((v) => !v.keepAudio || v.rate === 1, "a video keeping its audio must play at rate 1");

/** A block from the block directory (S5), filled with typed values — never HTML. */
export const BlockElement = z.strictObject({
  ...base, kind: z.literal("block"), blockId: z.string().min(1),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  /** Named moments inside the block, ms from its start (a word, a click). */
  sync: z.record(z.string(), ms).default({}),
  /** Asset slots the block draws (a screenshot, a logo). */
  tracks: z.record(z.string(), z.string().min(1)).default({}),
  /** ADR 0025: where in the tracked clip the block's first frame is; which half of a sandwiched block this is. */
  tracksInMs: ms.optional(),
  layer: z.enum(["behind", "front"]).optional(),
});

export const CharacterElement = z.strictObject({ ...base, ...characterFields });

export const Element = z.discriminatedUnion("kind", [ImageElement, TextElement, SolidElement, VideoElement, BlockElement, CharacterElement]);

/** The boundary INTO a shot. The previous shot plays on under it where the two overlap, and holds its last frame where they do not. */
export const Transition = z.strictObject({
  kind: z.enum(["cut", "crossfade", "dip", "push", "blurSwap"]),
  durationMs: z.number().int().min(80).max(1500),
});

/** Captions as ONE track with a style, not one element per word: the IR records intent. */
export const CaptionTrack = z
  .strictObject({
    cues: z.array(CaptionCue),
    style: z.enum(["plain", "karaoke", "pop", "blurIn", "pill"]).default("plain"), // pill: the spoken word on the kit's highlight
    groupWords: z.number().int().min(1).max(8).default(4),
    placement: z.enum(["bottom", "lowerThird", "center"]).default("bottom"),
  })
  .superRefine((track, ctx) => {
    for (const [i, cue] of track.cues.entries()) {
      const prev = track.cues[i - 1];
      if (prev && cue.startMs < prev.endMs) {
        ctx.addIssue({ code: "custom", message: `caption cues overlap or are out of order at index ${i}` });
      }
    }
  });

const within = (ctx: z.RefinementCtx, items: ReadonlyArray<{ id: string; startMs: number; durationMs: number }>,
  lengthMs: number, of: string) => {
  for (const e of items) {
    if (e.startMs + e.durationMs > lengthMs) ctx.addIssue({ code: "custom", message: `element ${e.id} runs past the end of ${of}` });
  }
};

export const ShotV2 = z
  .strictObject({
    id: z.string().min(1), startMs: ms, durationMs: positiveMs,
    elements: z.array(Element).min(1).max(12),
    transitionIn: Transition.default({ kind: "cut", durationMs: 80 }),
  })
  .superRefine((shot, ctx) => within(ctx, shot.elements, shot.durationMs, `shot ${shot.id}`));

export const AudioTrackV2 = z
  .strictObject({
    ...AudioTrack.shape,
    /** "source" is the sound of a video element, moved and trimmed with it. */
    role: z.enum(["narration", "music", "sfx", "source"]),
    /** Where in the asset playback starts, and stops. Absent `outMs` is the asset's end, as v1. */
    inMs: ms.default(0),
    outMs: ms.optional(),
    fadeInMs: ms.default(0), fadeOutMs: ms.default(0),
    /** The video element this track is the sound of. Present exactly when role is "source". */
    linkId: z.string().min(1).optional(),
    /** Music only: where somebody speaks, in film time. Given, it steps back there and nowhere else; absent, under any other sound. */
    duck: z.array(z.strictObject({ startMs: ms, endMs: ms })).optional(),
  })
  .refine((a) => a.outMs === undefined || a.outMs > a.inMs, "audio out-point is not after its in-point")
  .refine((a) => a.fadeOutMs === 0 || (a.outMs !== undefined && a.fadeOutMs <= a.outMs - a.inMs), "a fade-out needs an out-point, and must fit before it")
  .refine((a) => (a.role === "source") === (a.linkId !== undefined), "a source track, and only a source track, names the video it belongs to");

export const SegmentV2 = z
  .strictObject({
    id: z.string().min(1),
    kind: z.enum(["intro", "body", "outro"]),
    startMs: ms, durationMs: positiveMs,
    shots: z.array(ShotV2),
    overlays: z.array(Element).default([]),
    captions: CaptionTrack,
  })
  .superRefine((seg, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const shots = [...seg.shots].sort((a, b) => a.startMs - b.startMs);
    for (const [i, shot] of shots.entries()) {
      const end = shot.startMs + shot.durationMs;
      if (end > seg.durationMs) issue(`shot ${shot.id} runs past the end of segment ${seg.id}`);
      const next = shots[i + 1];
      // Two shots may share the length of the transition between them (ADR 0046), and nothing else.
      const shared = next === undefined || next.transitionIn.kind === "cut" ? 0 : next.transitionIn.durationMs;
      if (next && next.startMs + shared < end) issue(`shots ${shot.id} and ${next.id} overlap`);
      // A transition must not eat the shot it leaves; half is plan 02 §3.3's line.
      const t = next?.transitionIn;
      if (t && t.kind !== "cut" && t.durationMs > shot.durationMs / 2) {
        issue(`the ${t.kind} into ${next.id} is longer than half of ${shot.id}`);
      }
    }
    within(ctx, seg.overlays, seg.durationMs, `segment ${seg.id}`);
    const seen = new Set<string>();
    for (const e of [...seg.shots.flatMap((s) => s.elements), ...seg.overlays]) {
      if (seen.has(e.id)) issue(`two elements are called ${e.id}`);
      seen.add(e.id);
    }
  });

/** Every element of a segment with its start in FILM time — what linked audio is checked against. */
export function placedElements(seg: SegmentV2): Array<{ element: Element; atMs: number }> {
  return [
    ...seg.shots.flatMap((s) => s.elements.map((element) => ({ element, atMs: seg.startMs + s.startMs + element.startMs }))),
    ...seg.overlays.map((element) => ({ element, atMs: seg.startMs + element.startMs })),
  ];
}

export type ElementFrame = z.infer<typeof ElementFrame>; export type Tween = z.infer<typeof Tween>;
export type Element = z.infer<typeof Element>; export type Transition = z.infer<typeof Transition>;
export type CaptionTrack = z.infer<typeof CaptionTrack>; export type ShotV2 = z.infer<typeof ShotV2>;
export type AudioTrackV2 = z.infer<typeof AudioTrackV2>; export type SegmentV2 = z.infer<typeof SegmentV2>;
