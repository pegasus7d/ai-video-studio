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

/**
 * What the model is asked (ADR 0029): what is IN the picture, then only gentle motion that
 * keeps it. Asking for an event ("lifts off", "walks away") makes the model invent the
 * scene after it; a pan reveals pixels it must make up. Generic on purpose: no topic words.
 */
const KEEP_IT = "Everything in the picture stays in place. Slow, steady camera push-in. Same scene throughout, no new objects.";

/** The picture's description (its image prompt) plus the same gentle-motion suffix. */
export function motionPrompt(description: string): string {
  const d = description.trim();
  return `${d}${/[.!?]$/u.test(d) ? "" : "."} ${KEEP_IT}`;
}

/** The model's own clip (ADR 0029): 49 frames at 24 fps, ~2 s; ffmpeg fills it to the shot. */
export const CLIP_FRAMES = 49;
export const CLIP_FPS = 24;
// ponytail: an estimate from one measured clip (442 s for 49 frames at 480x832 with load,
// docs/experiments.md i2v row 14): ~3.7 min a clip-second. Re-measure after more runs.
export const MINUTES_PER_CLIP_SECOND = 3.7;
export const MINUTES_PER_SHOT = Math.ceil((MINUTES_PER_CLIP_SECOND * CLIP_FRAMES) / CLIP_FPS);

/** The level in a sentence, with its estimated extra time — what the chat and the run card say. */
export function animateSaid(level: AnimateLevel, shots?: number): string {
  if (level === "off") return "animation off — stills with camera motion";
  if (level === "hero") return `animating the opening shot — about +${MINUTES_PER_SHOT} min (estimate)`;
  return shots === undefined
    ? `animating every shot — about +${MINUTES_PER_SHOT} min a shot (estimate)`
    : `animating all ${shots} shots — about +${MINUTES_PER_SHOT * shots} min (estimate)`;
}
