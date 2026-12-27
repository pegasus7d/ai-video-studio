import { TimelineV1 } from "@core/timeline.ts";
import { audioFilter } from "@shared/audio-graph.ts";
import { AUDIO_ARGS } from "@shared/encode.ts";

/**
 * A long film drawn a part at a time. ffmpeg opens every picture of a graph at once, each scaled to
 * twice the canvas: 350 shots took 12.6 GB at 0.14 of real time, 25 took 1.8 GB at 0.55 (2026-12-27).
 */
export const PART_SHOTS = 24;

/** The film cut between shots, each part from its own zero with its captions and no sound; one part for a film of few shots. */
export function renderParts(film: TimelineV1): TimelineV1[] {
  const shots = film.segments.flatMap((seg) => [...seg.shots].sort((a, b) => a.startMs - b.startMs));
  const cues = film.segments.flatMap((seg) => seg.captions);
  return Array.from({ length: Math.ceil(shots.length / PART_SHOTS) }, (_, k) => {
    const mine = shots.slice(k * PART_SHOTS, (k + 1) * PART_SHOTS);
    const from = mine[0]!.startMs, to = shots[(k + 1) * PART_SHOTS]?.startMs ?? Infinity;
    const moved = <T extends { startMs: number }>(x: T): T => ({ ...x, startMs: x.startMs - from });
    return TimelineV1.parse({
      ...film, audio: [],
      segments: [{
        id: `part-${k}`, kind: "body", startMs: 0, durationMs: mine.reduce((t, s) => t + s.durationMs, 0), shots: mine.map(moved),
        captions: cues.filter((c) => c.startMs >= from && c.startMs < to).map((c) => ({ ...moved(c), endMs: c.endMs - from })),
      }],
    });
  });
}

/** The parts end to end, their pictures as they were encoded, with the whole film's sound. `listPath` names them, one `file '...'` a line. */
export function joinArgs(o: { film: TimelineV1; audioPaths: ReadonlyArray<string>; listPath: string; gainDb: number; outPath: string }): string[] {
  const mix = audioFilter(o.film.audio, { firstInput: 1, gainDb: o.gainDb });
  return [
    "-y", "-hide_banner", "-nostdin", "-f", "concat", "-safe", "0", "-i", o.listPath, ...o.audioPaths.flatMap((p) => ["-i", p]),
    ...(mix === undefined ? [] : ["-filter_complex", mix]), "-map", "0:v", ...(mix === undefined ? [] : ["-map", "[a]", ...AUDIO_ARGS]),
    "-c:v", "copy", "-movflags", "+faststart", o.outPath,
  ];
}
