import type { ClipOp } from "@core/clip-ops.ts";
import { loadBlocks } from "@core/block.ts";
import { TimelineV2, type Timeline } from "@core/timeline.ts";
import type { Element } from "@core/timeline-elements.ts";
import type { Artifact } from "@core/db/schema.ts";
import { outOf } from "@core/manifest.ts";
import { LandmarksOut, MatteOut } from "@shared/tracks.ts";

/**
 * Folded `effect` ops onto a footage film (plan 07 §4.7, ADR 0025), after the cursor
 * like `withBlocks`. Each becomes the matte sandwich as plain IR — the block's
 * `behind` half, the person (the same clip again, drawn through its matte), the block's
 * `front` half — so the draw order is in the Timeline, not hidden in a renderer.
 *
 * Effects bind to measurements by code: every `follows` slot gets the clip's
 * `landmarks` asset (a `camera` slot its camera path, S14) and `tracksInMs` puts the
 * block on the clip's clock. A clip with
 * no matte gets one undivided layer and one with no landmarks a field that never
 * reacts; `effect` refuses both when staged, and `checkEffects` says so on a stale one.
 */
export type ClipAnalysis = Readonly<Record<string, {
  readonly landmarks?: string | undefined; readonly matte?: string | undefined; readonly camera?: string | undefined;
  readonly size?: { readonly width: number; readonly height: number } | undefined;
}>>;

/**
 * Where a clip's footage is on the canvas: the rectangle a `contain` (or `blur`, which is
 * contain over a blurred fill) puts it in. Tracks are fractions of the clip, so an effect
 * drawn in this rectangle meets the hands where they are on screen and stays off the
 * fill. ponytail: `cover` and unknown sizes get the whole canvas — the fold places base
 * clips with `blur`, so an effect never lands on a cover clip today.
 */
export function clipRect(canvas: { width: number; height: number }, size: { width: number; height: number } | undefined,
  fit: "cover" | "contain" | "blur"): { x: number; y: number; w: number; h: number } {
  if (size === undefined || fit === "cover") return FULL;
  const s = Math.min(canvas.width / size.width, canvas.height / size.height);
  const [w, h] = [(size.width * s) / canvas.width, (size.height * s) / canvas.height];
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

const FULL = { x: 0, y: 0, w: 1, h: 1 };
const Z = 10;

export function withEffects(t: Timeline, clipOps: ReadonlyArray<ClipOp> | undefined, analysis: ClipAnalysis = {}): Timeline {
  const effects = (clipOps ?? []).flatMap((o) => (o.op === "effect" ? [o] : []));
  if (t.version !== 2 || effects.length === 0) return t;
  const seg = t.segments[0];
  if (seg === undefined) return t;
  const blocks = loadBlocks();
  const assets: Record<string, string> = { ...t.assets };
  const els: Element[] = [];

  for (const [i, fx] of effects.entries()) {
    const shot = seg.shots.find((s) => s.id === fx.clip);
    const video = shot?.elements.find((e) => e.kind === "video");
    const block = blocks.get(fx.block);
    // Stale (the clip since cut, the window past its end) or unknown: costs its own effect only.
    if (shot === undefined || video?.kind !== "video" || block === undefined || fx.fromMs >= shot.durationMs) continue;
    // Measured per SOURCE clip: a split or trimmed `clip-0001.1` reads `clip-0001`'s tracks, on its own in-point.
    const a = analysis[video.assetId] ?? {};
    const tracks: Record<string, string> = {};
    for (const [slot, f] of Object.entries(block.manifest.follows)) {
      const [kind, path] = f.of === "camera" ? ["camera", a.camera] : ["landmarks", a.landmarks];
      if (path === undefined) continue;
      assets[`${kind}-${video.assetId}`] = path;
      tracks[slot] = `${kind}-${video.assetId}`;
    }
    const startMs = shot.startMs + fx.fromMs;
    const durationMs = Math.min(Math.round(fx.seconds * 1000), shot.durationMs - fx.fromMs);
    const rect = clipRect(t.canvas, a.size, video.fit);
    const at = { startMs, durationMs, frame: rect, motion: [] };
    const half = (layer: "behind" | "front" | undefined, z: number): Element => ({
      id: `effect-${i}${layer === undefined ? "" : `-${layer}`}`, kind: "block", blockId: fx.block, params: fx.params,
      sync: {}, tracks, tracksInMs: video.inMs + fx.fromMs, ...(layer === undefined ? {} : { layer }), z, ...at,
    });
    if (!block.manifest.sandwich || a.matte === undefined) { els.push(half(undefined, Z + 2)); continue; }
    assets[`matte-${video.assetId}`] = a.matte;
    els.push(half("behind", Z), {
      id: `effect-${i}-person`, kind: "video", assetId: video.assetId, inMs: video.inMs + fx.fromMs, rate: video.rate,
      // Its box is the clip's own shape, so the mask, stretched to the box, lies on the picture.
      fit: rect === FULL ? video.fit : "cover", keepAudio: false, matte: `matte-${video.assetId}`, z: Z + 1, ...at,
    }, half("front", Z + 2));
  }

  if (els.length === 0) return t;
  return TimelineV2.parse({ ...t, assets, segments: t.segments.map((s, i) => (i === 0 ? { ...s, overlays: [...s.overlays, ...els] } : s)) });
}

/** Per source clip (`clip-0000`), the analyses a run used that resolved anything: what `effect` is checked against. */
export function resolvedTracks(used: ReadonlyArray<Artifact>): Map<string, Set<"landmarks" | "matte">> {
  const out = new Map<string, Set<"landmarks" | "matte">>();
  for (const a of used) {
    const kind = a.stage === "landmarks" || a.stage === "matte" ? a.stage : undefined;
    if (kind === undefined || a.status !== "ok") continue;
    if ((kind === "landmarks" ? outOf(a, LandmarksOut) : outOf(a, MatteOut)).measured === 0) continue;
    const clip = `clip-${a.unitId.split("-").at(-1)}`;
    out.set(clip, (out.get(clip) ?? new Set()).add(kind));
  }
  return out;
}
