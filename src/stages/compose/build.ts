import { TimelineV1 } from "@core/timeline.ts";
import { beatShots } from "@shared/kenburns.ts";
import { SILENT_SHOT_MS } from "@shared/dialogue.ts";
import { H3_FPS } from "@shared/h3-prompt.ts";
import type { Point } from "@shared/demo-zoom.ts";
import type { ComposeInput } from "@stages/compose/input.ts";
export { type ComposeBeat, type ComposeInput, SCENE_AIR_MS } from "@stages/compose/input.ts";

/**
 * A painted shot lasts exactly its frames (ADR 0043). The cut is put on the film's frame grid from the
 * start of the film, and rounded down: a cut a fraction late would drop the next shot's first frame.
 */
const paintedMs = (startMs: number, frames: number): number => {
  const first = Math.ceil((startMs * H3_FPS) / 1000 - 1e-6);
  return Math.floor(((first + frames) * 1000) / H3_FPS + 1e-6) - startMs;
};

/**
 * The pure fold (ADR 0005): every upstream artifact in, one Timeline out. No provider,
 * no I/O, no ffmpeg knowledge — which is exactly why the renderer stays swappable.
 *
 * `focus`: per image, where an overlong shot pushes (`saliency.ts`) — a function of the
 * image its path already pins, so not in the input.
 */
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
    // A beat with no narration is a clip with its own sound, already cut with a breath each side (ADR 0044).
    const [airBefore, airAfter] = beat.airMs ?? [0, 0];
    const leadMs = isFirst && beat.airMs === undefined && beat.audioAsset !== undefined ? leadInMs : airBefore;
    const breathMs = leadMs + (isLast && beat.airMs === undefined && beat.audioAsset !== undefined ? tailMs : airAfter);
    const silentMs = beat.audioAsset === undefined && beat.animation === undefined ? (beat.seconds ?? 0) * 1000 || SILENT_SHOT_MS : 1;
    const narrationMs = Math.max(silentMs, Math.round(beat.audioDurationMs ?? 0)) + breathMs;
    // An absolute target, per the edit vocabulary: "shot 3 = 7 seconds".
    const durationMs = edit?.seconds !== undefined ? Math.max(1, Math.round(edit.seconds * 1000))
      : beat.animation?.frames === undefined ? narrationMs : paintedMs(cursor, beat.animation.frames);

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

    if (beat.audioAsset !== undefined) audio.push({
      id: `nar-${String(beat.index).padStart(4, "0")}`,
      assetId: beat.audioAsset,
      role: "narration" as const,
      // Only the first clip waits. Every later one follows the picture, or the
      // lead-in would accumulate and the voice would drift behind the images.
      startMs: cursor + leadMs,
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
    const spoken = cursor + leadMs;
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
    if (isLast && beat.audioAsset !== undefined && tailMs > 0 && lastCue !== undefined) {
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
