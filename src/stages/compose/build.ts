import { parseTimeline, type Timeline } from "@core/timeline.ts";
import { kenBurnsPair } from "@shared/kenburns.ts";
import type { Edits } from "@core/edits.ts";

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
  /** Word timings relative to the START of this beat's audio. */
  readonly words: ReadonlyArray<{ word: string; startMs: number; endMs: number }>;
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
}

export function buildTimeline(input: ComposeInput): Timeline {
  const ordered = [...input.beats].sort((a, b) => a.index - b.index);
  if (ordered.length === 0) throw new Error("buildTimeline: no beats to compose");

  let cursor = 0;
  const shots = [];
  const captions = [];
  const audio = [];
  const edits = input.edits;

  for (const beat of ordered) {
    const shotId = `shot-${String(beat.index).padStart(4, "0")}`;
    const edit = edits?.shots[shotId];
    if (edit?.cut === true) continue;

    const narrationMs = Math.max(1, Math.round(beat.audioDurationMs));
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

    const seed = (input.seed ?? 0) + beat.index;
    // The move scales with how long the shot is on screen: narration decides
    // that here, and a fixed push across a fifteen-second shot is invisible.
    const motion = edit?.from !== undefined && edit.to !== undefined
      ? { from: edit.from, to: edit.to }
      : kenBurnsPair({ seed, durationMs });

    shots.push({
      id: shotId,
      assetId: beat.imageAsset,
      startMs: cursor,
      durationMs,
      ...motion,
    });

    audio.push({
      id: `nar-${String(beat.index).padStart(4, "0")}`,
      assetId: beat.audioAsset,
      role: "narration" as const,
      startMs: cursor,
      gainDb: edit?.gainDb ?? 0,
    });

    // Word timings arrive relative to their own clip; the timeline is absolute.
    //
    // Real STT output is NOT tidy: Whisper emits words that overlap their neighbour and
    // occasionally runs past the clip. A mock never does, which is why this normalisation
    // only became necessary once a real model was in the chain. Cues are pushed forward
    // to start no earlier than the previous one ends, and a word squeezed to nothing is
    // dropped rather than emitted as a zero-length cue the renderer cannot show.
    const ordered = [...beat.words].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
    const limit = cursor + durationMs;
    const overrides = edits?.captions[shotId];
    let floor = cursor;
    // Counted inside this shot, not across the whole video: a cue's ordinal must not
    // move when an earlier shot is cut.
    let ordinal = 0;

    for (const w of ordered) {
      const startMs = Math.max(floor, Math.min(limit, cursor + w.startMs));
      const endMs = Math.min(limit, Math.max(cursor + w.endMs, startMs));
      if (endMs <= startMs) continue;
      const override = overrides?.[String(ordinal)];
      // `was` is the staleness guard: if the word underneath has changed, the edit
      // belonged to a different video and is dropped rather than misapplied.
      const text = override !== undefined && override.was === w.word ? override.text : w.word;
      captions.push({ text, startMs, endMs });
      floor = endMs;
      ordinal += 1;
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

  return parseTimeline({
    version: 1,
    canvas: input.canvas,
    assets: input.assets,
    segments: [{ id: "body", kind: "body", startMs: 0, durationMs: cursor, shots, captions }],
    audio,
  });
}
