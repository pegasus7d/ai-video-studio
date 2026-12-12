import type { Segment } from "@core/timeline.ts";
import { kenBurnsTransform, tweenableTransform } from "@shared/composition/transform.ts";
import { pillTweens, type CaptionLine } from "@shared/composition/caption-lines.ts";

/**
 * What moves, and how — the half of a composition that makes a browser worth
 * the wall clock.
 *
 * Split from the document itself at the 200-line budget, on a seam worth
 * having: one file decides what is on the page, this one decides what it does
 * over time. Changing the look of a transition should not mean reading CSS.
 *
 * The values are measured, not invented. HyperFrames publishes a transition
 * table taken from its own finished films
 * (`skills/hyperframes/references/motion.md`): the blur swap is "out: opacity →
 * 0 with ~8 px blur in 0.13-0.2 s; in: blur → 0 in 0.13 s; the ground never
 * cuts". OpenMotion's `animate` skill supplies the curves, and one rule worth
 * repeating — entrances ease OUT, never in, because ease-in delays the exact
 * moment a viewer is watching.
 *
 * Everything here goes on the paused timeline rather than into CSS animation,
 * so a seek to any moment fully determines the frame. That is the property the
 * whole frame-by-frame approach rests on.
 */
const SWAP = { outS: 0.18, inS: 0.13, blurPx: 8 } as const;

/** Their schema counts in seconds; ours in milliseconds. */
const secs = (ms: number): string => String(Math.round(ms) / 1000);

const same = (a: { x: number; y: number; w: number; h: number }, b: typeof a): boolean =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

export function motionScript(
  seg: Segment, motion: "none" | "standard", lines: ReadonlyArray<CaptionLine>,
  /** Pill captions (the brand kit's): the spoken word on this colour instead of lit. */
  pill?: string,
): { tweens: string; cueTweens: string; lookTweens: string } {
  const moving = motion !== "none";
  const ease = moving ? "inOutCubic" : "linear";

  const tweens = seg.shots.map((s, i) => {
    const startMs = s.startMs;
    const endMs = s.startMs + s.durationMs;
    const start = secs(startMs);
    const end = secs(endMs);

    // Visibility is on the timeline, so a seek to any time fully determines the
    // frame — the property the whole frame-by-frame approach rests on.
    //
    // With motion, a seam is a blur swap instead of a cut: the arriving shot
    // begins before the leaving one is gone, so the ground never cuts. The
    // FIRST shot has nothing to arrive from, and fading it up from black would
    // be a different decision than the one asked for.
    const arrive = !moving || i === 0
      ? `
      timeline.set("#${s.id} .pic", { opacity: 1, visibility: "visible"${moving ? `, filter: "blur(0px)"` : ""} }, ${start});`
      : `
      timeline.set("#${s.id} .pic", { visibility: "visible" }, ${secs(startMs - SWAP.inS * 1000)});
      timeline.fromTo("#${s.id} .pic",
        { opacity: 0, filter: "blur(${SWAP.blurPx}px)" },
        { opacity: 1, filter: "blur(0px)", duration: ${SWAP.inS}, ease: "outQuart" },
        ${secs(startMs - SWAP.inS * 1000)});`;

    const isLast = i === seg.shots.length - 1;
    const leave = !moving || isLast
      ? `
      timeline.set("#${s.id} .pic", { opacity: 0, visibility: "hidden" }, ${end});`
      : `
      timeline.to("#${s.id} .pic",
        { opacity: 0, filter: "blur(${SWAP.blurPx}px)", duration: ${SWAP.outS}, ease: "inCubic" },
        ${secs(endMs - SWAP.outS * 1000)});
      timeline.set("#${s.id} .pic", { opacity: 0, visibility: "hidden" }, ${end});`;

    const move = same(s.from, s.to)
      ? `
      timeline.set("#${s.id} .kb", { transform: "${kenBurnsTransform(s.from)}" }, ${start});`
      : `
      timeline.fromTo("#${s.id} .kb",
        { transform: "${tweenableTransform(s.from)}" },
        { transform: "${tweenableTransform(s.to)}", duration: ${secs(s.durationMs)}, ease: "${ease}" },
        ${start});`;

    return `${move}${arrive}${leave}`;
  }).join("");

  // A word that appears is a subtitle; a word that arrives is a title. The rise
  // is small on purpose — at this size anything more reads as a bounce.
  // A line arrives, holds while its words are spoken, and leaves. Inside it the
  // word being said is lit and the rest stay readable — a viewer can see where
  // they are in the sentence, which is the whole point of a line.
  const cueTweens = lines.map((line, i) => {
    const show = moving
      ? `
      timeline.set("#cue-${i} span", { visibility: "visible" }, ${secs(line.startMs)});
      timeline.fromTo("#cue-${i} span",
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.13, ease: "outQuart" },
        ${secs(line.startMs)});`
      : `
      timeline.set("#cue-${i} span", { opacity: 1, visibility: "visible" }, ${secs(line.startMs)});`;

    const words = pill !== undefined ? "" : line.words.map((w, j) => {
      const lit = `
      timeline.set("#cue-${i}-w${j}", { color: "#ffffff" }, ${secs(w.startMs)});`;
      // Back to the resting colour when the next word takes over, so exactly one
      // word is lit at a time rather than the line filling up and staying full.
      const dim = `
      timeline.set("#cue-${i}-w${j}", { color: "rgba(255,255,255,0.55)" }, ${secs(w.endMs)});`;
      return `${lit}${dim}`;
    }).join("");

    return `${show}${words}
      timeline.set("#cue-${i} span", { opacity: 0, visibility: "hidden" }, ${secs(line.endMs)});`;
  }).join("") + (pill === undefined ? "" : pillTweens(lines, pill));


  // Grain, stepped from the TIMELINE rather than by a CSS animation.
  //
  // HyperFrames' own example runs `animation: grain-noise .5s steps(1)
  // infinite`, which is driven by wall-clock time. We render by seeking a
  // paused timeline, so that would either freeze on one frame or make a frame
  // depend on how long its screenshot took — the one thing this whole approach
  // must not allow. Eight positions at 12/s is enough to read as grain and
  // repeats on a cycle no viewer can see.
  const GRAIN_STEPS = [
    [0, 0], [13, 29], [29, 7], [7, 23], [23, 11], [11, 31], [31, 17], [17, 5],
  ] as const;
  const lookTweens = !moving ? "" : Array.from(
    { length: Math.ceil((seg.durationMs / 1000) * 12) },
    (_, i) => {
      const [x, y] = GRAIN_STEPS[i % GRAIN_STEPS.length] ?? [0, 0];
      return `
      timeline.set("#look-grain", { x: ${x}, y: ${y} }, ${secs((i * 1000) / 12)});`;
    },
  ).join("");

  return { tweens, cueTweens, lookTweens };
}
