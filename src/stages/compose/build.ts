import { parseTimeline, type Timeline } from "@core/timeline.ts";
import { kenBurnsPair } from "@shared/kenburns.ts";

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
}

export function buildTimeline(input: ComposeInput): Timeline {
  const ordered = [...input.beats].sort((a, b) => a.index - b.index);
  if (ordered.length === 0) throw new Error("buildTimeline: no beats to compose");

  let cursor = 0;
  const shots = [];
  const captions = [];
  const audio = [];

  for (const beat of ordered) {
    const durationMs = Math.max(1, Math.round(beat.audioDurationMs));
    const seed = (input.seed ?? 0) + beat.index;

    shots.push({
      id: `shot-${String(beat.index).padStart(4, "0")}`,
      assetId: beat.imageAsset,
      startMs: cursor,
      durationMs,
      ...kenBurnsPair({ seed }),
    });

    audio.push({
      id: `nar-${String(beat.index).padStart(4, "0")}`,
      assetId: beat.audioAsset,
      role: "narration" as const,
      startMs: cursor,
      gainDb: 0,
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
    let floor = cursor;

    for (const w of ordered) {
      const startMs = Math.max(floor, Math.min(limit, cursor + w.startMs));
      const endMs = Math.min(limit, Math.max(cursor + w.endMs, startMs));
      if (endMs <= startMs) continue;
      captions.push({ text: w.word, startMs, endMs });
      floor = endMs;
    }

    cursor += durationMs;
  }

  return parseTimeline({
    version: 1,
    canvas: input.canvas,
    assets: input.assets,
    segments: [{ id: "body", kind: "body", startMs: 0, durationMs: cursor, shots, captions }],
    audio,
  });
}
