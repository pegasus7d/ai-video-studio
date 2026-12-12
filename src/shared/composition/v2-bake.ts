import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Block } from "@core/block.ts";
import type { Element } from "@core/timeline-elements.ts";
import { bakeParticles, type Baked, type PathPoint } from "@shared/bake/particles.ts";
import { apply, fromTo, IDENTITY, invert, type M3 } from "@shared/camera-path.ts";
import { CameraPath, LandmarkTracks, type TrackFrame } from "@shared/tracks.ts";

/**
 * A baked block's frames, made while the page is written (plan 07 §4.7, ADR 0025).
 *
 * The followed point is read from the block's `tracks` asset (a `landmarks` file), put
 * on the film's frame clock from `tracksInMs`, and handed to the bake; the page gets the
 * result inline and only draws frame n of it. A sandwiched half gets only its own layer.
 * The render's key covers all of it: the Timeline names the tracks and params, and
 * `blockFilesHash` hashes the bake's code.
 *
 * World lock (S14): a block that follows `camera` is baked in the scene as seen on the
 * frame where it starts. A hand seen on screen is carried into that frame before the
 * bake reads it, and each baked frame is carried back to the screen by the camera path.
 * Where the path is lost the last transform holds; with no path at all it is screen space.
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

/** Per film frame, start-frame scene -> screen: the last one seen held over a lost stretch. */
export function sceneToScreen(camera: CameraPath | undefined, inMs: number, frames: number, fps: number): M3[] {
  let last = IDENTITY;
  return Array.from({ length: frames }, (_, k) => (last = (camera && fromTo(camera, inMs, inMs + (k * 1000) / fps)) ?? last));
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** `read` returns an asset's parsed JSON; each follow parses its own kind. */
export function bakedFor(e: BlockEl, block: Block, params: Record<string, string | number | boolean>,
  durationMs: number, fps: number, read: (assetId: string) => unknown): Pick<Baked, "fps" | "xy"> | undefined {
  const m = block.manifest;
  if (m.bake === undefined) return undefined;
  const frames = Math.max(1, Math.round((durationMs * fps) / 1000));
  const follows = Object.entries(m.follows);
  const [slot, follow] = follows.find(([, f]) => f.of !== "camera") ?? [];
  const asset = slot === undefined ? undefined : e.tracks[slot];
  const cameraAsset = follows.filter(([, f]) => f.of === "camera").map(([k]) => e.tracks[k]).find((a) => a !== undefined);
  const inMs = e.tracksInMs ?? 0;
  const toScreen = cameraAsset === undefined ? undefined : sceneToScreen(CameraPath.parse(read(cameraAsset)), inMs, frames, fps);
  // No track: a field that drifts and is never pushed (how blocks:check draws it). An
  // effect that follows a track it has none of is refused before it gets here (`no-track`).
  const seen: PathPoint[] = asset === undefined || follow === undefined || follow.of === "camera"
    ? Array.from({ length: frames }, () => undefined)
    : followedPath(LandmarkTracks.parse(read(asset)), follow.of, inMs, frames, fps);
  const path = toScreen === undefined ? seen : seen.map((p, k) => (p === undefined ? p : apply(invert(toScreen[k]!), p)));
  const num = (k: string) => Number(params[k]);
  const baked = bakeParticles(path, { count: num("count"), radius: num("radius"), front: num("front"), seed: num("seed") }, fps);
  const xy = toScreen === undefined ? baked.xy : baked.xy.map((pts, k) => pts.map((_, j) =>
    r4(apply(toScreen[k]!, [pts[j & ~1]!, pts[j | 1]!])[j & 1]!)));
  if (e.layer === undefined) return { fps, xy };
  const mine = baked.layer.map((l) => l === (e.layer === "front" ? 1 : 0));
  return { fps, xy: xy.map((pts) => pts.filter((_, j) => mine[j >> 1])) };
}

/** An analysis asset's JSON, read from the page's asset base (local files). */
export const tracksReader = (assetBase: string, assets: Readonly<Record<string, string>>) => (id: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(`${assetBase}/${assets[id] ?? id}`), "utf8"));
