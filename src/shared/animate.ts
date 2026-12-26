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
 * The shots made in 3D, whatever the animate level: a 3D subject over an empty place (ADR 0033),
 * or a series shot painted whole (ADR 0043). Never over a supplied photograph.
 */
export function subjectBeats(beats: ReadonlyArray<{ index: number; subject?: unknown; shot?: unknown }>, image: ReadonlyMap<number, { source?: string | undefined }>, shots: Edits["shots"]): number[] {
  return beats.filter((b) => (b.subject !== undefined || b.shot !== undefined) && image.has(b.index) && image.get(b.index)?.source === undefined && shots[shotId(b.index)]?.cut !== true).map((b) => b.index);
}

/**
 * One clip per picture (i2v #8): per animated beat, the beat whose clip it plays — the first
 * animated beat showing the same picture (`key`: its source, else its path). A chosen beat
 * brings the beats right after it that hold its picture, which compose merges into one shot.
 */
export function clipOwners(pictures: ReadonlyArray<{ index: number; key: string }>, chosen: ReadonlyArray<number>): Map<number, number> {
  const picked = new Set(chosen);
  const owners = new Map<number, number>();
  const first = new Map<string, number>();
  let prev: { index: number; key: string } | undefined;
  for (const p of [...pictures].sort((a, b) => a.index - b.index)) {
    if (picked.has(p.index) || (prev !== undefined && prev.key === p.key && owners.has(prev.index))) {
      if (!first.has(p.key)) first.set(p.key, p.index);
      owners.set(p.index, first.get(p.key)!);
    }
    prev = p;
  }
  return owners;
}

/** A picture that would animate: the beat that owns its clip, its number in the film (1-based), its beats, and whether a mark forces it. */
export interface PictureToAnimate { readonly owner: number; readonly picture: number; readonly beats: number[]; readonly forced: boolean }

/** `clipOwners` grouped per picture, numbered in film order, with the per-shot marks that force animation (they skip the ambient check). */
export function picturesToAnimate(pictures: ReadonlyArray<{ index: number; key: string }>, level: AnimateLevel, shots: Edits["shots"]): PictureToAnimate[] {
  const number = new Map<string, number>();
  for (const p of [...pictures].sort((a, b) => a.index - b.index)) if (!number.has(p.key)) number.set(p.key, number.size + 1);
  const keyOf = new Map(pictures.map((p) => [p.index, p.key]));
  const out = new Map<number, PictureToAnimate>();
  for (const [beat, owner] of clipOwners(pictures, animatedBeats(pictures.map((p) => p.index), level, shots))) {
    const g = out.get(owner) ?? { owner, picture: number.get(keyOf.get(owner)!)!, beats: [], forced: false };
    out.set(owner, { ...g, beats: [...g.beats, beat], forced: g.forced || shots[shotId(beat)]?.animate === true });
  }
  return [...out.values()];
}

/** A shot longer than this gets the 2x slow loop: a 1.5 s loop repeating fast reads as a GIF. */
export const SLOW_AFTER_MS = 3000;

/**
 * What the model is asked (ADR 0029, 0030): what is IN the picture, then a locked camera.
 * Asking for an event ("lifts off", "walks away") makes the model invent the scene after
 * it; a camera move in the clip fights the loop and the shot's own move, which compose
 * draws on the clip instead (i2v #8: 0 px camera shift). Generic on purpose: no topic words.
 */
const KEEP_IT = "The main subject stays in place. Static camera, locked-off tripod shot. Same scene throughout.";

/**
 * Event wording an image prompt may carry ("as it lifts off violently"): the clip must never
 * be asked for it (ADR 0029). Generic motion-event verbs only, never topic words.
 * ponytail: a verb list; a model rewriting the description to its ambient motion replaces it if events slip through.
 */
const EVENT = /\b(?:lift(?:s|ing|ed)? off|take(?:s)? off|taking off|launch(?:es|ing|ed)?|(?:fl(?:y|ies|ying)|walk(?:s|ing)?|run(?:s|ning)?|driv(?:e|es|ing)|ride(?:s)?|riding) (?:away|off|into)|explod(?:e|es|ing)|collaps(?:e|es|ing)|crash(?:es|ing)? (?:into|down)|(?:leave|leaves|leaving) the frame)\b/iu;
/** A clause that narrates what happens next: "as it ...", "while they ...". */
const WHILE = /\s*,?\s+\b(?:as|while|before|after|until|when)\s+(?:it|they|he|she|we|the|its|their)\b.*$/iu;

/** The picture's description minus the beat's recorded look and any event, as one sentence. */
export function stillOf(description: string, style?: string): string {
  let d = description.trim();
  if (style !== undefined && style.trim() !== "" && d.endsWith(style.trim())) d = d.slice(0, -style.trim().length);
  const clauses = d.replace(/[\s.!?]+$/u, "").split(/\s*[;,]\s*/u).map((c) => c.replace(WHILE, ""));
  const kept: string[] = [];
  for (const c of clauses) {
    const at = c.search(EVENT);
    if (at >= 0) { const head = c.slice(0, at).replace(/\s+(?:that|which|and|who)\s*$/iu, "").trim(); if (head !== "" && kept.length === 0) kept.push(head); break; }
    if (c.trim() !== "") kept.push(c.trim());
  }
  return kept.join(", ").replace(/[\s.!?]+$/u, "");
}

/** The picture's description (its image prompt, without its look or any event) plus the same locked-camera suffix. */
export function motionPrompt(description: string, style?: string): string {
  return `${stillOf(description, style)}. ${KEEP_IT}`;
}

/**
 * The model's own clip (ADR 0029): 49 frames at 24 fps, ~2 s, at most 73 (~3 s) whatever
 * the shot's length. The provider makes it a loop (`cinemagraph.ts`); compose repeats it.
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

/** Once the pictures are checked (ADR 0030): how many of them will animate, and what that adds. */
export function animateCount(n: number, of: number): string {
  return n === 0 ? `animating 0 of ${of} pictures — stills with camera motion` : `animating ${n} of ${of} pictures — about +${MINUTES_PER_SHOT * n} min (estimate)`;
}

/** The level in a sentence, with its estimated extra time — what the chat and the run card say; `missing` when the model cannot run. */
export function animateSaid(level: AnimateLevel, shots?: number, missing?: string): string {
  if (level === "off") return "animation off — stills with camera motion";
  if (missing !== undefined) return `animation unavailable (${missing}; see avs doctor) — stills with camera motion`;
  if (level === "hero") return `animating the opening shot — about +${MINUTES_PER_SHOT} min (estimate)`;
  // One clip per picture, and only a picture where something moves on its own (ADR 0030): an upper bound until checked.
  return shots === undefined
    ? `animating every picture with something that moves on its own — about +${MINUTES_PER_SHOT} min a picture (estimate)`
    : `animating up to ${shots} pictures (only those with something that moves on its own) — about +${MINUTES_PER_SHOT * shots} min at most (estimate)`;
}
