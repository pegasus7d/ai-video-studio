import { TimelineV1 } from "@core/timeline.ts";
import { beatShots } from "@shared/kenburns.ts";
import type { Edits } from "@core/edits.ts";
import type { Gesture } from "@core/timeline-character.ts";
import type { Point } from "@shared/demo-zoom.ts";

/**
 * The pure fold (ADR 0005): every upstream artifact in, one Timeline out. No provider,
 * no I/O, no ffmpeg knowledge — which is exactly why the renderer stays swappable.
 */
export interface ComposeBeat {
  readonly index: number;
  readonly text: string;
  readonly audioAsset: string;
  readonly audioDurationMs: number;
  readonly imageAsset: string;
  /** More pictures for this beat; each gets its own shot inside it, the voice unmoved. */
  readonly moreImageAssets?: ReadonlyArray<string> | undefined;
  /** The same picture as the beat before (fewer pictures than beats): move it differently. */
  readonly held?: boolean | undefined;
  /** Word timings relative to the START of this beat's audio. */
  readonly words: ReadonlyArray<{ word: string; startMs: number; endMs: number }>;
  /** A character film only (`character.ts`): this beat's mouth track, the gesture named for it, and a presenter's clip (`presenter.ts`). */
  readonly mouth?: ReadonlyArray<readonly [number, number]> | undefined;
  readonly gesture?: Gesture | undefined;
  readonly clipAsset?: string | undefined;
}

export interface ComposeInput {
  readonly canvas: { width: number; height: number; fps: number };
  readonly beats: ReadonlyArray<ComposeBeat>;
  /** assetId -> path relative to the run workspace. */
  readonly assets: Readonly<Record<string, string>>;
  readonly seed?: number;
  /**
   * Edits applied INSIDE this fold, never to the Timeline it returns.
   *
   * The cursor below is the only thing keeping shots, narration offsets and caption
   * cues aligned. Lengthening a shot in the finished Timeline would leave its audio
   * and every later cue where they were, and the video would drift out of sync. So
   * `retime` and `cut` must change the cursor, which means they belong here.
   *
   * An edit naming a shot that no longer exists is ignored: beats renumber when the
   * script changes, and a stale edit should cost its own effect, not the whole run.
   */
  readonly edits?: Edits;
  /**
   * A music bed under the whole film.
   *
   * One track, not one per beat: a bed is continuous, and cutting it at every
   * image change is what makes a bed sound stitched. Absent means silence,
   * which is what every film here was until the check pointed out that six of
   * eight had no sound under the voice at all.
   */
  readonly bed?: { assetId: string; gainDb: number } | undefined;
  /**
   * A beat of picture before the first word.
   *
   * `captions.md`: a caption already on screen when the film starts reads as
   * part of the player rather than part of the film. The check calls it
   * `caption_at_zero` and it fired on every film this project has made. The
   * picture still starts at zero — the first frame is the thumbnail — the
   * VOICE starts late and the first shot is longer by the same amount.
   */
  readonly leadInMs?: number;
  /**
   * How long the last shot outlives its narration.
   *
   * `motion.md`: the film's final line holds at least two seconds, because it
   * is the one a viewer is still reading when the picture goes. Ours held 400
   * ms and then cut to black.
   */
  readonly tailMs?: number;
  /** The rig the narrator is drawn as; absent, the film has no character and stays v1. */
  readonly character?: string | undefined;
  /** Per image asset, its parallax layers, drawn after the fold (`parallax.ts`). */ readonly parallax?: Readonly<Record<string, { foreground: string; background: string }>> | undefined;
}

/** `focus`: per image, where an overlong shot pushes (`saliency.ts`); a function of the image its path pins, so not in the input. */
export function buildTimeline(input: ComposeInput, focus: Readonly<Record<string, Point>> = {}): TimelineV1 {
  const ordered = [...input.beats].sort((a, b) => a.index - b.index);
  if (ordered.length === 0) throw new Error("buildTimeline: no beats to compose");
  // The voice starts a beat late; the picture does not.
  const leadInMs = Math.max(0, Math.round(input.leadInMs ?? 0));
  const tailMs = Math.max(0, Math.round(input.tailMs ?? 0));

  let cursor = 0;
  const shots: ReturnType<typeof beatShots> = [];
  const captions = [];
  const audio = [];
  const edits = input.edits;

  for (const [position, beat] of ordered.entries()) {
    const shotId = `shot-${String(beat.index).padStart(4, "0")}`;
    const edit = edits?.shots[shotId];
    if (edit?.cut === true) continue;

    // By POSITION, not by `shots.length`: a cut shot never reaches `shots`,
    // and inferring from an array being built is also a circular type.
    const isFirst = position === 0;
    const isLast = position === ordered.length - 1;
    // The breath is part of the shot, not a gap between shots: a gap would be
    // a blank frame, which the check rightly calls a P0.
    const breathMs = (isFirst ? leadInMs : 0) + (isLast ? tailMs : 0);
    const narrationMs = Math.max(1, Math.round(beat.audioDurationMs)) + breathMs;
    // An absolute target, per the edit vocabulary: "shot 3 = 7 seconds".
    const durationMs = edit?.seconds === undefined
      ? narrationMs
      : Math.max(1, Math.round(edit.seconds * 1000));

    // Refused rather than clipped: AudioTrack has no out-point, so a shot shorter
    // than its narration would play speech past the picture. Saying so beats
    // silently producing a video that drifts.
    if (durationMs < narrationMs) {
      throw new Error(
        `retime ${shotId} to ${durationMs}ms is shorter than its narration ` +
          `(${narrationMs}ms); speech cannot be trimmed — the IR has no audio out-point`,
      );
    }

    // The move scales with how long the shot is on screen: narration decides
    // that here, and a fixed push across a fifteen-second shot is invisible.
    shots.push(...beatShots({
      id: shotId, assets: [beat.imageAsset, ...(beat.moreImageAssets ?? [])],
      startMs: cursor, durationMs, seed: (input.seed ?? 0) + beat.index, focus,
      ...(beat.held === true && shots.length > 0 ? { after: shots[shots.length - 1] } : {}),
      ...(edit?.from !== undefined && edit.to !== undefined ? { motion: { from: edit.from, to: edit.to } } : {}),
    }));

    audio.push({
      id: `nar-${String(beat.index).padStart(4, "0")}`,
      assetId: beat.audioAsset,
      role: "narration" as const,
      // Only the first clip waits. Every later one follows the picture, or the
      // lead-in would accumulate and the voice would drift behind the images.
      startMs: cursor + (isFirst ? leadInMs : 0),
      gainDb: edit?.gainDb ?? 0,
    });

    // Word timings arrive relative to their own clip; the timeline is absolute.
    //
    // Real STT output is NOT tidy: Whisper emits words that overlap their neighbour and
    // occasionally runs past the clip. A mock never does, which is why this normalisation
    // only became necessary once a real model was in the chain. Cues are pushed forward
    // to start no earlier than the previous one ends, and a word squeezed to nothing is
    // dropped rather than emitted as a zero-length cue the renderer cannot show.
    // Named for what it is: `ordered` is already the beats, and shadowing it
    // here put the loop's own `isLast` in a temporal dead zone.
    const spokenWords = [...beat.words].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    // Cues are relative to their own clip, and that clip may have waited.
    const spoken = cursor + (isFirst ? leadInMs : 0);
    const limit = cursor + durationMs;
    const overrides = edits?.captions[shotId];
    let floor = spoken;
    // Counted inside this shot, not across the whole video: a cue's ordinal must not
    // move when an earlier shot is cut.
    let ordinal = 0;

    for (const w of spokenWords) {
      const startMs = Math.max(floor, Math.min(limit, spoken + w.startMs));
      const endMs = Math.min(limit, Math.max(spoken + w.endMs, startMs));
      if (endMs <= startMs) continue;
      const override = overrides?.[String(ordinal)];
      // `was` is the staleness guard: if the word underneath has changed, the edit
      // belonged to a different video and is dropped rather than misapplied.
      const text = override !== undefined && override.was === w.word ? override.text : w.word;
      captions.push({ text, startMs, endMs });
      floor = endMs;
      ordinal += 1;
    }

    // The final line stays up while the picture holds.
    //
    // Holding the last SHOT longer did not fix `last_line_short`, because the
    // rule measures the LINE and a cue ends when its word does. A subtitle
    // behaves the other way round: the last line of a film stays on screen
    // until the picture goes, which is the whole reason for the tail.
    const lastCue = captions.at(-1);
    if (isLast && tailMs > 0 && lastCue !== undefined) {
      captions[captions.length - 1] = { ...lastCue, endMs: limit };
    }

    cursor += durationMs;
  }

  // The bed last, so it mixes under narration that is already placed.
  if (input.bed !== undefined) {
    audio.push({
      id: "bed", assetId: input.bed.assetId, role: "music" as const,
      startMs: 0, gainDb: input.bed.gainDb,
    });
  }

  return TimelineV1.parse({
    version: 1,
    canvas: input.canvas, assets: input.assets,
    segments: [{ id: "body", kind: "body", startMs: 0, durationMs: cursor, shots, captions }],
    audio,
  });
}
