import { TimelineV2, type Timeline } from "@core/timeline.ts";
import type { ShotV2 } from "@core/timeline-elements.ts";
import { upgrade } from "@core/timeline-upgrade.ts";
import type { ComposeInput } from "@stages/compose/build.ts";
import { namedShots } from "@shared/sub-shots.ts";

/** A painted shot's steps and cloth, under the narrator. ponytail: a fixed step down; duck it like the bed if a loud shot covers the voice. */
const OWN_SOUND_DB = -6;

/**
 * Image-to-video in the film (ADR 0027, 0030): an animated shot loops its cinemagraph clip
 * full frame for the whole shot, and the shot's camera move is drawn ON the clip. The still
 * stays underneath, making the same move, as the fallback layer. Never a rewind, never a
 * handoff from the clip back to the still.
 * A painted shot (ADR 0043) is not that: its clip plays once, unmoved, with its own sound under the voice.
 * Where nobody narrates, its own sound is the voice (ADR 0044), and plays as it is.
 * Nothing animated, and the film is returned as it was: still, v1, ffmpeg-renderable.
 *
 * An overlong animated beat was split into moves (`sub-shots.ts`); they fold back into one
 * shot spanning the beat. Consecutive animated shots playing the same clip (a held picture)
 * merge into one continuous shot with one camera move. A beat without a clip keeps its moves.
 */
export function withAnimation(film: Timeline, input: ComposeInput): Timeline {
  const clips = new Map(input.beats.filter((b) => b.animation !== undefined)
    .map((b) => [`shot-${String(b.index).padStart(4, "0")}`, b.animation!.assetId]));
  const painted = new Set(input.beats.filter((b) => b.animation?.frames !== undefined).map((b) => `shot-${String(b.index).padStart(4, "0")}`));
  const narrated = new Set(input.beats.filter((b) => b.audioAsset !== undefined).map((b) => `shot-${String(b.index).padStart(4, "0")}`));
  const t = upgrade(film);
  if (!t.segments.some((seg) => seg.shots.some((s) => clips.has(s.id)))) return film;

  const segments = t.segments.map((seg) => ({ ...seg, shots: spanAnimated(seg.shots, clips) }));
  return TimelineV2.parse({
    ...t,
    audio: [...t.audio, ...segments.flatMap((seg) => seg.shots).filter((s) => painted.has(s.id)).map((s) => ({
      id: `${s.id}-anim-audio`, assetId: clips.get(s.id)!, role: "source" as const, linkId: `${s.id}-anim`,
      startMs: s.startMs, gainDb: narrated.has(s.id) ? OWN_SOUND_DB : 0, inMs: 0, outMs: s.durationMs,
    }))],
    segments: segments.map((seg) => ({
      ...seg,
      shots: seg.shots.map((shot) => {
        const assetId = clips.get(shot.id);
        if (assetId === undefined) return shot;
        const still = shot.elements.find((e) => e.kind === "image");
        const own = painted.has(shot.id);
        const kenBurns = !own && still?.kind === "image" ? still.kenBurns : undefined;
        const top = Math.max(0, ...shot.elements.map((e) => e.z)) + 1;
        return { ...shot, elements: [...shot.elements, {
          id: `${shot.id}-anim`, kind: "video", assetId, inMs: 0, rate: 1, fit: "cover", keepAudio: own, loop: !own,
          startMs: 0, durationMs: shot.durationMs, z: top, frame: { x: 0, y: 0, w: 1, h: 1 }, motion: [],
          ...(kenBurns === undefined ? {} : { kenBurns }),
        }] };
      }),
    })),
  });
}

/** A shot stretched to `d`, with every element that ran to its end. */
function stretch(s: ShotV2, d: number): ShotV2 {
  if (d === s.durationMs) return s;
  return { ...s, durationMs: d, elements: s.elements.map((e) => (e.startMs + e.durationMs === s.durationMs ? { ...e, durationMs: d - e.startMs } : e)) };
}

/** Each animated beat's `-mN` moves folded into its first shot, and a run of shots on one clip into the first of them. */
function spanAnimated(shots: ReadonlyArray<ShotV2>, clips: ReadonlyMap<string, string>): ShotV2[] {
  const move = /-m\d+$/u;
  const span = new Map(namedShots(shots).map((s) => [s.id, s.durationMs]));
  const out: ShotV2[] = [];
  for (const s of shots) {
    if (move.test(s.id) && clips.has(s.id.replace(move, ""))) continue;
    const d = clips.has(s.id) ? span.get(s.id) ?? s.durationMs : s.durationMs;
    const prev = out.at(-1);
    const joins = prev !== undefined && clips.has(s.id) && clips.get(prev.id) === clips.get(s.id) && prev.startMs + prev.durationMs === s.startMs;
    if (joins) out[out.length - 1] = stretch(prev, prev.durationMs + d);
    else out.push(stretch(s, d));
  }
  return out;
}
