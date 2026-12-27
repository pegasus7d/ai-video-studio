import { TimelineV2 } from "@core/timeline.ts";
import type { Element, Transition } from "@core/timeline-elements.ts";

/**
 * A footage film as the sequence of clips it is, and back. Everything a film's clips need
 * placing by is worked out in `write`: where each starts, how two meet, what sound each keeps.
 */
export type ClipRefusalCode = "no-such-clip" | "overrun" | "too-short" | "overlap" | "inside-word"
  | "no-such-words" | "no-transcript" | "no-sound" | "would-empty-video" | "not-footage" | "collateral" | "invalid";

export class ClipRefusal extends Error {
  constructor(readonly code: ClipRefusalCode, message: string) { super(message); }
}

/** One clip of the sequence, in its source's time. */
export interface Clip {
  id: string; assetId: string; inMs: number; outMs: number; rate: number;
  keepAudio: boolean; gainDb: number; fit: "cover" | "contain" | "blur"; transitionIn: Transition;
  /** How long its sound starts before its picture, or runs on after it. */
  leadMs: number; tailMs: number;
}
export interface Pinned { element: Element; anchor: string; offsetMs: number }

/** Shorter than this is a flash, not a clip. */
export const MIN_MS = 100;
export const lengthOf = (c: Clip): number => Math.round((c.outMs - c.inMs) / c.rate);
export const refuse = (code: ClipRefusalCode, message: string): never => { throw new ClipRefusal(code, message); };

export function read(t: TimelineV2): { clips: Clip[]; pinned: Pinned[] } {
  const seg = t.segments[0];
  if (t.segments.length !== 1 || seg === undefined) return refuse("not-footage", "a footage film is one segment of clips");
  const clips = seg.shots.map((s): Clip => {
    const v = s.elements[0];
    if (s.elements.length !== 1 || v?.kind !== "video") return refuse("not-footage", `${s.id} is not a clip; clip ops edit footage films`);
    const sound = t.audio.find((a) => a.linkId === v.id);
    return { id: s.id, assetId: v.assetId, inMs: v.inMs, outMs: v.inMs + Math.round(v.durationMs * v.rate), rate: v.rate,
      keepAudio: v.keepAudio, gainDb: sound?.gainDb ?? 0, fit: v.fit, transitionIn: s.transitionIn,
      leadMs: Math.max(0, v.inMs - (sound?.inMs ?? v.inMs)), tailMs: Math.max(0, (sound?.outMs ?? 0) - v.inMs - Math.round(v.durationMs * v.rate)) };
  });
  const pinned = seg.overlays.map((element) => {
    // The later of two that overlap: an overlay starts with its clip more often than in another's last half second.
    const host = seg.shots.findLast((s) => element.startMs >= s.startMs && element.startMs < s.startMs + s.durationMs) ?? seg.shots[0]!;
    return { element, anchor: host.id, offsetMs: element.startMs - host.startMs };
  });
  return { clips, pinned };
}

/** A plain cut in the middle of a wave clicks; this is too short to hear as a fade. */
const CLICK_MS = 10;
interface Join {
  readonly transition: Transition;
  /** How long both clips play at once. */
  readonly overMs: number;
  /** How long before the pictures change the sounds do; negative: after. */
  readonly soundMs: number;
  readonly fadeMs: number;
}
const NO_JOIN: Join = { transition: { kind: "cut", durationMs: 80 }, overMs: 0, soundMs: 0, fadeMs: 0 };

/** How a clip meets the one before it (ADR 0046). A transition never takes more than half of either clip. */
function join(prev: Clip | undefined, c: Clip, t: TimelineV2): Join {
  if (prev === undefined) return { ...NO_JOIN, transition: c.transitionIn };
  const half = Math.floor(Math.min(lengthOf(prev), lengthOf(c)) / 2);
  const fits = c.transitionIn.kind !== "cut" && half >= 80;
  const overMs = fits ? Math.min(c.transitionIn.durationMs, half) : 0;
  const left = (t.sources?.[prev.assetId]?.durationMs ?? prev.outMs) - prev.outMs;
  const heard = prev.keepAudio || c.keepAudio;
  const soundMs = !heard ? 0 : c.leadMs > 0 ? Math.min(c.leadMs, c.inMs, half) : -Math.min(prev.tailMs, Math.max(0, left), half);
  // Two pieces of one clip, end to end, are one sound: a fade there would be a hole in it.
  const same = prev.assetId === c.assetId && prev.outMs === c.inMs && prev.gainDb === c.gainDb && prev.rate === c.rate;
  return { transition: fits ? { ...c.transitionIn, durationMs: overMs } : { kind: "cut", durationMs: 80 }, overMs, soundMs, fadeMs: overMs > 0 ? overMs : same ? 0 : CLICK_MS };
}

export function write(t: TimelineV2, clips: ReadonlyArray<Clip>, pinned: ReadonlyArray<Pinned>): TimelineV2 {
  const seg = t.segments[0]!;
  let cursor = 0;
  const at = new Map<string, { startMs: number; durationMs: number }>();
  const joins = clips.map((c, i) => join(clips[i - 1], c, t));
  const shots = clips.map((c, i) => {
    const place = { startMs: cursor - joins[i]!.overMs, durationMs: lengthOf(c) };
    at.set(c.id, place);
    cursor = place.startMs + place.durationMs;
    return { id: c.id, ...place, transitionIn: joins[i]!.transition, elements: [{
      id: `${c.id}-v`, kind: "video" as const, assetId: c.assetId, inMs: c.inMs, rate: c.rate, fit: c.fit,
      keepAudio: c.keepAudio, startMs: 0, durationMs: place.durationMs, z: 0, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [],
    }] };
  });
  const overlays = pinned.flatMap((p) => {
    const host = at.get(p.anchor);
    if (host === undefined) return [];
    // An overlay outlives a clip trimmed under it only up to the clip's end.
    const durationMs = Math.min(p.element.durationMs, host.durationMs - p.offsetMs);
    return durationMs <= 0 ? [] : [{ ...p.element, startMs: host.startMs + p.offsetMs, durationMs }];
  });
  const sound = shots.flatMap((s, i) => {
    const c = clips[i]!;
    if (!c.keepAudio) return [];
    const into = joins[i]!, out = joins[i + 1] ?? NO_JOIN;
    return [{ id: `${c.id}-v-audio`, assetId: c.assetId, role: "source" as const, linkId: `${c.id}-v`,
      startMs: s.startMs - into.soundMs, gainDb: c.gainDb, inMs: c.inMs - into.soundMs, outMs: c.inMs + s.durationMs - out.soundMs,
      fadeInMs: into.fadeMs, fadeOutMs: out.fadeMs }];
  });
  const draft = {
    ...t,
    segments: [{ ...seg, durationMs: Math.max(1, cursor), shots, overlays }],
    audio: [...t.audio.filter((a) => a.role !== "source"), ...sound],
  };
  const parsed = TimelineV2.safeParse(draft);
  return parsed.success ? parsed.data : refuse("invalid", parsed.error.issues[0]?.message ?? "the edited film does not parse");
}
