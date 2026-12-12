import type { AnimateLevel } from "@core/config/profile.schema.ts";
import type { Edits } from "@core/edits.ts";

/**
 * Image-to-video, the parts that are rules rather than a model (ADR 0027): which beats
 * move, how a clip fills its shot, the motion prompt, and what the chat says it costs.
 */

const shotId = (index: number) => `shot-${String(index).padStart(4, "0")}`;

/**
 * The beats a level animates. `hero` is the first beat not cut. A mark (`animate` op)
 * wins either way, so "animate shot 3" works on any film and "keep the opening still" too.
 */
export function animatedBeats(indices: ReadonlyArray<number>, level: AnimateLevel, shots: Edits["shots"]): number[] {
  const live = [...indices].sort((a, b) => a - b).filter((i) => shots[shotId(i)]?.cut !== true);
  const hero = live[0];
  return live.filter((i) => {
    const mark = shots[shotId(i)]?.animate;
    if (mark !== undefined) return mark;
    return level === "all" || (level === "hero" && i === hero);
  });
}

/** The lowest playback rate the IR allows (`VideoElement.rate`). */
const SLOWEST = 0.25;

/**
 * How a clip plays across its shot: trimmed at speed when long enough, slowed to fill
 * when not (a retimed shot outgrew it), never slower than a quarter. A shorter element
 * leaves the still under it showing, which is the clip's own first frame.
 */
export function clipFit(clipMs: number, shotMs: number): { rate: number; durationMs: number } {
  if (clipMs >= shotMs) return { rate: 1, durationMs: shotMs };
  const rate = Math.max(SLOWEST, clipMs / shotMs);
  return { rate, durationMs: Math.min(shotMs, Math.round(clipMs / rate)) };
}

const s = (ms: number) => (ms / 1000).toFixed(3);

/**
 * ffmpeg argv that makes the model's clip the target length: trimmed when longer;
 * played forward then back when up to twice as long, so it ends on the still it began
 * on; and past that, forward, back, then the still held.
 */
export function fillArgs(o: { src: string; out: string; clipMs: number; targetMs: number }): string[] {
  const tail = ["-t", s(o.targetMs), "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", o.out];
  if (o.targetMs <= o.clipMs) return ["-y", "-i", o.src, ...tail];
  const hold = o.targetMs > 2 * o.clipMs ? `,tpad=stop_mode=clone:stop_duration=${s(o.targetMs - 2 * o.clipMs)}` : "";
  const graph = `[0:v]split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0${hold}[v]`;
  return ["-y", "-i", o.src, "-filter_complex", graph, "-map", "[v]", ...tail];
}

/** Gentle motion a still can carry without inventing a new scene. Generic on purpose. */
const VERBS = [
  "subtle natural motion, slow camera push-in",
  "gentle ambient movement, slow pan to the right",
  "soft movement in the light and air, camera slowly drifts left",
  "slow cinematic dolly forward, elements sway gently",
  "light breeze moves through the scene, steady camera",
  "slow pull-back, gentle living motion",
] as const;

/** The beat's own image prompt plus one motion verb, picked by seed so a re-run asks the same. */
export function motionPrompt(imagePrompt: string, seed: number): string {
  const verb = VERBS[Math.abs(Math.trunc(seed)) % VERBS.length]!;
  return `${imagePrompt.trim().replace(/[.,;\s]+$/u, "")}, ${verb}, consistent with the first frame, no new objects`;
}

// ponytail: an estimate until the `i2v` batch eval times one 5 s clip on this M4; replace with its number.
export const MINUTES_PER_SHOT = 15;

/** The level in a sentence, with its estimated extra time — what the chat and the run card say. */
export function animateSaid(level: AnimateLevel, shots?: number): string {
  if (level === "off") return "animation off — stills with camera motion";
  if (level === "hero") return `animating the opening shot — about +${MINUTES_PER_SHOT} min (estimate)`;
  return shots === undefined
    ? `animating every shot — about +${MINUTES_PER_SHOT} min a shot (estimate)`
    : `animating all ${shots} shots — about +${MINUTES_PER_SHOT * shots} min (estimate)`;
}
