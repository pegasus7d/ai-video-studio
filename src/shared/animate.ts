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

/**
 * How a clip plays across its shot: at speed, trimmed to the shot, never stretched. A
 * shorter clip ends on the still it began on, and the still's camera move carries the rest
 * of the shot (ADR 0029, i2v #7: longer clips cost far more and broke the picture).
 */
export function clipFit(clipMs: number, shotMs: number): { rate: number; durationMs: number } {
  return { rate: 1, durationMs: Math.min(clipMs, shotMs) };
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

/**
 * The model's own clip (ADR 0029): 49 frames at 24 fps, ~2 s, at most 73 (~3 s) whatever
 * the shot's length. The provider plays it forward then back; compose does the rest.
 */
export const CLIP_FRAMES = 49;
export const CLIP_MAX_FRAMES = 73;
export const CLIP_FPS = 24;

/** Wall-clock seconds measured for one 480p clip on this M4, load included (docs/experiments.md i2v rows 14-15). */
const MEASURED: ReadonlyArray<readonly [frames: number, seconds: number]> = [[49, 442], [97, 1212]];

/**
 * A clip's estimated time: the measured points, joined by straight lines, never below the
 * shortest. Not linear in length: attention spans every frame, so 2x the frames cost 2.7x.
 * ponytail: two points; past 97 frames the last line extends, which undercounts — add a point if a longer clip is ever allowed.
 */
export function clipSeconds(frames: number): number {
  const [a, b] = [MEASURED[0]!, MEASURED[MEASURED.length - 1]!];
  if (frames <= a[0]) return a[1];
  return Math.round(a[1] + ((frames - a[0]) * (b[1] - a[1])) / (b[0] - a[0]));
}

/** What the chat says one animated shot adds: the default clip's time, in whole minutes up. */
export const MINUTES_PER_SHOT = Math.ceil(clipSeconds(CLIP_FRAMES) / 60);

/** The level in a sentence, with its estimated extra time — what the chat and the run card say. */
export function animateSaid(level: AnimateLevel, shots?: number): string {
  if (level === "off") return "animation off — stills with camera motion";
  if (level === "hero") return `animating the opening shot — about +${MINUTES_PER_SHOT} min (estimate)`;
  return shots === undefined
    ? `animating every shot — about +${MINUTES_PER_SHOT} min a shot (estimate)`
    : `animating all ${shots} shots — about +${MINUTES_PER_SHOT * shots} min (estimate)`;
}
