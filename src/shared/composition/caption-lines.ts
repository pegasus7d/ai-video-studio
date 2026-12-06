import type { CaptionCue } from "@core/timeline.ts";

/**
 * Word cues, grouped into readable lines.
 *
 * The first browser renders put ONE WORD on screen at a time — "light", alone,
 * centred in a 1920x1080 frame — because the IR carries one cue per word and the
 * composition rendered exactly that. It reads as a fault rather than a subtitle:
 * there is no sentence to be inside, and a word on screen for 160ms is a flash.
 *
 * A line is what a person reads; the word being spoken is what they follow. So
 * the grouping happens here and the highlight happens on the timeline, which
 * keeps both deterministic and keeps a model well away from either.
 *
 * ffmpeg's path does not need this: libass renders a subtitle track and a
 * subtitle track is already lines. This is the cost of owning the renderer.
 */
export interface CaptionLine {
  readonly startMs: number;
  readonly endMs: number;
  readonly words: ReadonlyArray<CaptionCue>;
}

export interface LineOptions {
  /** Longest line. Six is about a second and a half of speech, and one glance. */
  readonly maxWords?: number;
  /** A silence this long ends the line: a pause in speech is a pause in reading. */
  readonly maxGapMs?: number;
}

/** A word that ends a sentence ends a line, pause or no pause. */
const TERMINAL = /[.!?](["')\]]*)$/u;

export function groupIntoLines(
  cues: ReadonlyArray<CaptionCue>, opts: LineOptions,
): CaptionLine[] {
  const maxWords = opts.maxWords ?? 6;
  const maxGapMs = opts.maxGapMs ?? 400;

  const lines: CaptionLine[] = [];
  let current: CaptionCue[] = [];

  const flush = (): void => {
    if (current.length === 0) return;
    lines.push({
      startMs: current[0]?.startMs ?? 0,
      // The line holds until its LAST word ends, not until the next line starts:
      // otherwise it vanishes on the word still being read.
      endMs: current.at(-1)?.endMs ?? 0,
      words: current,
    });
    current = [];
  };

  for (const cue of cues) {
    const previous = current.at(-1);
    const gap = previous === undefined ? 0 : cue.startMs - previous.endMs;
    if (previous !== undefined && (current.length >= maxWords || gap >= maxGapMs)) flush();
    current.push(cue);
    if (TERMINAL.test(cue.text)) flush();
  }
  flush();

  return lines;
}
