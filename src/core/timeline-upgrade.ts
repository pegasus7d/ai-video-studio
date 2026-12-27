import type { Timeline, TimelineV1, TimelineV2 } from "@core/timeline.ts";
import type { Element, ShotV2 } from "@core/timeline-elements.ts";

/**
 * Between the two versions of the IR (ADR 0017).
 *
 * `requirements()` is what a renderer reads to decide whether it can draw a film, and
 * the only reason it can refuse honestly instead of silently flattening one.
 * `upgrade()` is total and pure, and `requirements(upgrade(v1))` is empty: that is
 * the proof a v1 film needs nothing the still renderer lacks. `downgrade()` is its
 * inverse on exactly the films that need nothing, which is how ffmpeg renders a v2.
 *
 * Computed, never stored: a stored copy is a second truth that can disagree.
 */
export type Requirement = "elements" | "transitions" | "captionMotion" | "audioTrim" | "video" | "blocks" | "character";

const FULL = { x: 0, y: 0, w: 1, h: 1 } as const;
const isFull = (f: { x: number; y: number; w: number; h: number }) => f.x === 0 && f.y === 0 && f.w === 1 && f.h === 1;

/** A shot ffmpeg can draw: one still, full frame, its whole length, moving only by Ken Burns. */
function plainImage(shot: ShotV2): Extract<Element, { kind: "image" }> | undefined {
  const [e, ...rest] = shot.elements;
  if (e?.kind !== "image" || rest.length > 0) return undefined;
  const plain = e.startMs === 0 && e.durationMs === shot.durationMs && isFull(e.frame) && e.motion.length === 0 && e.fit === "cover";
  return plain ? e : undefined;
}

export function requirements(t: Timeline): ReadonlySet<Requirement> {
  const need = new Set<Requirement>();
  if (t.version === 1) return need;
  for (const seg of t.segments) {
    const elements = [...seg.shots.flatMap((s) => s.elements), ...seg.overlays];
    if (seg.overlays.length > 0 || seg.shots.some((s) => plainImage(s) === undefined)) need.add("elements");
    if (elements.some((e) => e.kind === "video")) need.add("video");
    if (elements.some((e) => e.kind === "block")) need.add("blocks");
    if (elements.some((e) => e.kind === "character")) need.add("character");
    if (seg.shots.some((s) => s.transitionIn.kind !== "cut")) need.add("transitions");
    // ASS draws one plain cue at the bottom; anything else is the browser's.
    if (seg.captions.style !== "plain" || seg.captions.placement !== "bottom") need.add("captionMotion");
  }
  if (t.audio.some((a) => a.inMs > 0 || a.outMs !== undefined || a.fadeInMs > 0 || a.fadeOutMs > 0)) need.add("audioTrim");
  return need;
}

export function upgrade(t: Timeline): TimelineV2 {
  if (t.version === 2) return t;
  return {
    version: 2,
    canvas: t.canvas,
    assets: t.assets,
    segments: t.segments.map((seg) => ({
      id: seg.id, kind: seg.kind, startMs: seg.startMs, durationMs: seg.durationMs,
      shots: seg.shots.map((s) => ({
        id: s.id, startMs: s.startMs, durationMs: s.durationMs,
        elements: [{
          id: `${s.id}-img`, kind: "image" as const, assetId: s.assetId,
          startMs: 0, durationMs: s.durationMs, z: 0, frame: { ...FULL }, motion: [], fit: "cover" as const,
          kenBurns: { from: s.from, to: s.to },
        }],
        transitionIn: { kind: "cut" as const, durationMs: 80 },
      })),
      overlays: [],
      captions: { cues: seg.captions, style: "plain" as const, groupWords: 4, placement: "bottom" as const },
    })),
    audio: t.audio.map((a) => ({ ...a, inMs: 0, fadeInMs: 0, fadeOutMs: 0 })),
  };
}

/** The v1 a requirement-free v2 is. Throws, naming what, for any other. */
export function downgrade(t: Timeline): TimelineV1 {
  if (t.version === 1) return t;
  const need = requirements(t);
  if (need.size > 0) throw new Error(`this timeline needs ${[...need].join(", ")}, which v1 cannot say`);
  return {
    version: 1,
    canvas: t.canvas,
    assets: t.assets,
    segments: t.segments.map((seg) => ({
      id: seg.id, kind: seg.kind, startMs: seg.startMs, durationMs: seg.durationMs,
      shots: seg.shots.map((s) => {
        const e = plainImage(s);
        if (e === undefined) throw new Error(`downgrade: shot ${s.id} is not a plain still`);
        return { id: s.id, assetId: e.assetId, startMs: s.startMs, durationMs: s.durationMs,
          from: e.kenBurns?.from ?? { ...FULL }, to: e.kenBurns?.to ?? { ...FULL } };
      }),
      captions: seg.captions.cues,
    })),
    audio: t.audio.map(({ id, assetId, role, startMs, gainDb }) => {
      if (role === "source") throw new Error(`downgrade: ${id} is a video's sound`);
      return { id, assetId, role, startMs, gainDb };
    }),
  };
}

/** The film as it is drawn with captions off. */
export function withoutCaptions(t: Timeline): Timeline {
  return t.version === 1
    ? { ...t, segments: t.segments.map((s) => ({ ...s, captions: [] })) }
    : { ...t, segments: t.segments.map((s) => ({ ...s, captions: { ...s.captions, cues: [] } })) };
}
