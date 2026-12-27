import { loadBlocks } from "@core/block.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import { paramsOf } from "@shared/composition/v2-blocks.ts";
import { bakedFor } from "@shared/composition/v2-bake.ts";
import { line, type FilmFinding, type FilmRule } from "@shared/film-check/rules.ts";
import { fromTo } from "@shared/camera-path.ts";
import { CameraPath, LandmarkTracks } from "@shared/tracks.ts";

/** The rules `checkEffects` evaluates; every other rule is `not_run` from here. */
export const EFFECT_RULES: ReadonlyArray<FilmRule> = ["effect_over_face", "track_unresolved", "matte_flicker"];

/**
 * A footage film's effects against the measurements they follow (plan 07 §4.7, S13):
 *
 * - `track_unresolved`: the clip has no landmarks (the stars never react) or no matte
 *   (none go behind the person), or the hand was not found for part of the window; for
 *   a block that follows the camera (S14), no camera path (drawn in screen space, so it
 *   slides with a pan) or the camera lost for part of the window (the stars hold still).
 *   Reported, never silent: an effect drawn in screen space without a word is the
 *   failure this exists for.
 * - `matte_flicker`: the person's matte coverage jumps by more than `JUMP` between
 *   samples at least `JUMPS` times inside the effect — a person blinking in and out.
 * - `effect_over_face`: at some frame the front stars cover more than half the face.
 *   Read from the same bake the page draws, so it is the drawing that is measured.
 */
export interface MatteCoverage { readonly fps: number; readonly coverage: ReadonlyArray<number> }

const JUMP = 0.1;
const JUMPS = 3;
const OVER_FACE = 0.5;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** `tracks` returns an analysis asset's JSON (a landmarks file or a camera path), or undefined. */
export function checkEffects(t: TimelineV2, tracks: (assetId: string) => unknown,
  matte: (assetId: string) => MatteCoverage | undefined): FilmFinding[] {
  const out: FilmFinding[] = [];
  const blocks = loadBlocks();
  const { width, height, fps } = t.canvas;
  for (const e of t.segments.flatMap((s) => s.overlays.map((o) => ({ ...o, startMs: s.startMs + o.startMs })))) {
    const find = (rule: FilmRule, measured: Record<string, number>, floor: Record<string, number>, problem: string, change: string) =>
      out.push({ rule, level: "P1", atMs: e.startMs, element: e.id, measured, floor, message: line(e.startMs, e.id, problem, change) });
    const fromMs = e.kind === "block" ? e.tracksInMs ?? 0 : e.kind === "video" ? e.inMs : 0;

    if (e.kind === "video" && e.matte !== undefined) {
      const m = matte(e.matte);
      if (m === undefined) continue;
      const window = m.coverage.slice(Math.floor((fromMs * m.fps) / 1000), Math.ceil(((fromMs + e.durationMs) * m.fps) / 1000));
      const jumps = window.slice(1).filter((c, i) => Math.abs(c - window[i]!) > JUMP).length;
      if (jumps >= JUMPS) find("matte_flicker", { jumps }, { maxJumps: JUMPS - 1, jump: JUMP }, `the person's matte jumps ${jumps} times`, "try the other matte provider");
      continue;
    }
    const block = e.kind === "block" ? blocks.get(e.blockId) : undefined;
    if (e.kind !== "block" || block === undefined) continue;
    const m = block.manifest;
    const slot = Object.keys(m.follows)[0];
    const asset = slot === undefined ? undefined : e.tracks[slot];
    if (e.layer !== "front") {
      if (slot !== undefined && asset === undefined) find("track_unresolved", { unresolved: 1 }, { max: 0 }, "the clip has no hand track, so the effect never reacts", "remove the effect: nothing measures a clip any more");
      if (m.sandwich && e.layer === undefined) find("track_unresolved", { matte: 0 }, { matte: 1 }, "the clip has no matte, so nothing goes behind the person", "remove the effect: nothing measures a clip any more");
    }
    const camSlot = Object.entries(m.follows).find(([, f]) => f.of === "camera")?.[0];
    if (camSlot !== undefined && e.layer !== "front") {
      const cam = e.tracks[camSlot] === undefined ? undefined : tracks(e.tracks[camSlot]!);
      if (cam === undefined) find("track_unresolved", { camera: 0 }, { camera: 1 }, "the clip has no camera path, so the effect is drawn in screen space and slides with any pan", "remove the effect: nothing measures a clip any more");
      else {
        const path = CameraPath.parse(cam);
        const win = path.frames.filter((f) => f.tMs >= fromMs && f.tMs < fromMs + e.durationMs);
        const lostCam = win.filter((f) => fromTo(path, fromMs, f.tMs) === undefined).length / Math.max(1, win.length);
        if (lostCam > 0) find("track_unresolved", { cameraLost: r3(lostCam) }, { max: 0 }, `the camera was lost for ${Math.round(lostCam * 100)} % of the effect, where the stars hold still on screen`, "move the effect, or pick a steadier stretch");
      }
    }
    const raw = asset === undefined ? undefined : tracks(asset);
    if (raw === undefined) continue;
    const tr = LandmarkTracks.parse(raw);
    const step = 1000 / tr.fps;
    const inWindow = tr.frames.filter((f) => f.tMs >= fromMs - step / 2 && f.tMs < fromMs + e.durationMs);
    const lost = inWindow.filter((f) => f.status === "unresolved").length / Math.max(1, inWindow.length);
    if (e.layer !== "front" && lost > 0) find("track_unresolved", { unresolved: r3(lost) }, { max: 0 }, `the hand was not found for ${Math.round(lost * 100)} % of the effect`, "move the effect to where the hand is seen");
    if (e.layer === "behind") continue;
    // The front stars against the face box, frame by frame, from the bake the page draws.
    const params = paramsOf(e, block);
    const xy = bakedFor(e, block, params, e.durationMs, fps, (id) => tracks(id))?.xy ?? [];
    const star = 4 * Number(params["size"] ?? 0) ** 2 * (height / width);
    let worst = 0;
    for (const [k, pts] of xy.entries()) {
      const face = tr.frames[Math.floor((fromMs + (k * 1000) / fps) / step)]?.face;
      if (face === undefined) continue;
      const [fx, fy, fw, fh] = face;
      let n = 0;
      for (let j = 0; j < pts.length; j += 2) if (pts[j]! >= fx && pts[j]! <= fx + fw && pts[j + 1]! >= fy && pts[j + 1]! <= fy + fh) n++;
      worst = Math.max(worst, (n * star) / Math.max(1e-9, fw * fh));
    }
    if (worst > OVER_FACE) find("effect_over_face", { covered: r3(worst) }, { max: OVER_FACE }, `front stars cover ${Math.round(worst * 100)} % of the face`, "fewer or smaller stars, or fewer in front");
  }
  return out;
}
