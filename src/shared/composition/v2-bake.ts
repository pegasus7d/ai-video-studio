import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Block } from "@core/block.ts";
import type { Element } from "@core/timeline-elements.ts";
import { bakeParticles, type Baked, type PathPoint } from "@shared/bake/particles.ts";
import { LandmarkTracks, type TrackFrame } from "@shared/tracks.ts";

/**
 * A baked block's frames, made while the page is written (plan 07 §4.7, ADR 0025).
 *
 * The followed point is read from the block's `tracks` asset (a `landmarks` file), put
 * on the film's frame clock from `tracksInMs`, and handed to the bake; the page gets the
 * result inline and only draws frame n of it. A sandwiched half gets only its own layer.
 * The render's key covers all of it: the Timeline names the tracks and params, and
 * `blockFilesHash` hashes the bake's code.
 */
type BlockEl = Extract<Element, { kind: "block" }>;
type Of = Block["manifest"]["follows"][string]["of"];

const INDEX_TIP = 8;

/** The point a hand follow means, on one sampled frame; undefined when it was not measured. */
function pointOf(f: TrackFrame, of: Of): PathPoint {
  const side = of === "hand.L.index" ? "L" : of === "hand.R.index" ? "R" : undefined;
  // ponytail: with two hands up, the surer one; a block that wants both names two follows.
  const hand = f.hands.filter((h) => side === undefined || h.side === side).sort((a, b) => b.score - a.score)[0];
  return hand?.points[INDEX_TIP];
}

/** The followed point at each film frame: linear between samples, nothing across an unresolved one. */
export function followedPath(tracks: LandmarkTracks, of: Of, inMs: number, frames: number, fps: number): PathPoint[] {
  const step = 1000 / tracks.fps;
  return Array.from({ length: frames }, (_, k) => {
    const t = inMs + (k * 1000) / fps;
    const i = Math.min(tracks.frames.length - 1, Math.floor(t / step));
    const [a, b] = [tracks.frames[i], tracks.frames[i + 1]];
    const pa = a === undefined ? undefined : pointOf(a, of);
    if (pa === undefined) return undefined;
    const pb = b === undefined ? undefined : pointOf(b, of);
    if (pb === undefined) return pa;
    const w = Math.min(1, Math.max(0, (t - a!.tMs) / Math.max(1, b!.tMs - a!.tMs)));
    return [pa[0] + w * (pb[0] - pa[0]), pa[1] + w * (pb[1] - pa[1])];
  });
}

export function bakedFor(e: BlockEl, block: Block, params: Record<string, string | number | boolean>,
  durationMs: number, fps: number, read: (assetId: string) => LandmarkTracks): Pick<Baked, "fps" | "xy"> | undefined {
  const m = block.manifest;
  if (m.bake === undefined) return undefined;
  const frames = Math.max(1, Math.round((durationMs * fps) / 1000));
  const [slot, follow] = Object.entries(m.follows)[0] ?? [];
  const asset = slot === undefined ? undefined : e.tracks[slot];
  // No track: a field that drifts and is never pushed (how blocks:check draws it). An
  // effect that follows a track it has none of is refused before it gets here (`no-track`).
  const path: PathPoint[] = asset === undefined || follow === undefined
    ? Array.from({ length: frames }, () => undefined)
    : followedPath(read(asset), follow.of, e.tracksInMs ?? 0, frames, fps);
  const num = (k: string) => Number(params[k]);
  const baked = bakeParticles(path, { count: num("count"), radius: num("radius"), front: num("front"), seed: num("seed") }, fps);
  if (e.layer === undefined) return { fps, xy: baked.xy };
  const mine = baked.layer.map((l) => l === (e.layer === "front" ? 1 : 0));
  return { fps, xy: baked.xy.map((xy) => xy.filter((_, j) => mine[j >> 1])) };
}

/** A landmarks asset, read from the page's asset base (local files). */
export const tracksReader = (assetBase: string, assets: Readonly<Record<string, string>>) => (id: string): LandmarkTracks =>
  LandmarkTracks.parse(JSON.parse(readFileSync(fileURLToPath(`${assetBase}/${assets[id] ?? id}`), "utf8")));
