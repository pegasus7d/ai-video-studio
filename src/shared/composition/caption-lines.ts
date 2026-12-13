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
  /** Shortest line, taken from the line before when it ended only for room (pills: 2). A one-word sentence stays one. */
  readonly minWords?: number;
  /** A silence this long ends the line: a pause in speech is a pause in reading. */
  readonly maxGapMs?: number;
  /**
   * Longest line in CHARACTERS. Six short words read in a glance; six long ones
   * do not, and the film check counts both.
   */
  readonly maxChars?: number;
  /**
   * Hold floors, HyperFrames': 0.4 s for two words or fewer, otherwise
   * 0.75 × (0.5 s + 0.3 s a word). A line that cannot be held this long joins
   * its neighbour instead of flashing.
   */
  readonly shortLineMs?: number;
  readonly holdBaseMs?: number;
  readonly holdPerWordMs?: number;
  readonly holdFraction?: number;
}

/** What a line of this many words needs, to be read. */
export function holdFloorMs(words: number, o: LineOptions = {}): number {
  if (words <= 2) return o.shortLineMs ?? 400;
  return Math.round((o.holdFraction ?? 0.75)
    * ((o.holdBaseMs ?? 500) + (o.holdPerWordMs ?? 300) * words));
}

/**
 * A line nobody can read is worse than no line.
 *
 * The film check over eight real films found 29 caption faults in 65, the
 * largest category by far, and `caption_flash` was most of them: a line on
 * screen for 1380 ms that needs 1500. The grouper split on words and pauses
 * and never asked whether the result could be READ.
 *
 * So a line below its hold floor joins the line AFTER it, while the join stays
 * inside the word and character caps. Forwards rather than backwards because
 * the next line has not been read yet; merging into one already gone would put
 * words on screen after they were spoken. The last line is left alone — nothing
 * follows it, and its shortness is `last_line_short`, a different fault whose
 * fix is to hold the final shot.
 */
function joinUnreadable(
  lines: ReadonlyArray<CaptionLine>, endings: ReadonlyArray<"cap" | "break">,
  maxWords: number, maxChars: number, opts: LineOptions,
): CaptionLine[] {
  const out: CaptionLine[] = [];
  // Index into `endings` of the line currently at the end of `out`.
  let lastIndex = -1;

  for (const [i, line] of lines.entries()) {
    const previous = out.at(-1);
    // A line that ended at a pause or a full stop is finished. Joining it
    // forwards would run a sentence into the next one.
    const mayJoin = lastIndex >= 0 && endings[lastIndex] === "cap";
    const words = previous === undefined ? [] : [...previous.words, ...line.words];
    const fits = previous !== undefined
      && words.length <= maxWords
      && words.map((w) => w.text).join(" ").length <= maxChars;

    // Does the line BEFORE this one still fall short? Then pull this one into it.
    if (previous !== undefined && mayJoin && fits
      && previous.endMs - previous.startMs < holdFloorMs(previous.words.length, opts)) {
      out[out.length - 1] = { startMs: previous.startMs, endMs: line.endMs, words };
      lastIndex = i;
      continue;
    }
    out.push(line);
    lastIndex = i;
  }

  return out;
}

/**
 * Whisper times sub-word pieces: run_mxkhpf9a's "7.8 km/s—and" arrived as "7", ".8", "km",
 * "-s—and", and a group broke between them, so the screen read "-s—and". A cue that starts
 * mid-word (with punctuation that cannot open one) is glued to the word before it.
 */
const FRAGMENT = /^[^\p{L}\p{N}\s"'“‘([{¿¡$£€#@&*+]/u;
export function joinFragments(cues: ReadonlyArray<CaptionCue>): CaptionCue[] {
  const out: CaptionCue[] = [];
  for (const cue of cues) {
    const before = out.at(-1);
    if (before !== undefined && FRAGMENT.test(cue.text)) out[out.length - 1] = { ...before, text: before.text + cue.text, endMs: cue.endMs };
    else out.push(cue);
  }
  return out;
}

/** A word that ends a sentence ends a line, pause or no pause. */
const TERMINAL = /[.!?।॥](["')\]]*)$/u;

export function groupIntoLines(
  cues: ReadonlyArray<CaptionCue>, opts: LineOptions,
): CaptionLine[] {
  const maxWords = opts.maxWords ?? 6;
  const maxGapMs = opts.maxGapMs ?? 400;
  const maxChars = opts.maxChars ?? 42;

  const chars = (words: ReadonlyArray<CaptionCue>): number =>
    words.map((w) => w.text).join(" ").length;

  const lines: CaptionLine[] = [];
  // Why each line ended. A line that ended because it ran out of room may be
  // joined to the next; one that ended at a pause or a full stop may NOT —
  // joining across a sentence boundary produces a line that reads wrong, which
  // is a worse fault than the flash it would fix. Two tests caught this.
  const endings: Array<"cap" | "break"> = [];
  let current: CaptionCue[] = [];
  let ending: "cap" | "break" = "cap";

  const flush = (): void => {
    if (current.length === 0) return;
    const before = lines.at(-1);
    const take = before === undefined || endings.at(-1) !== "cap" ? 0
      : Math.min((opts.minWords ?? 1) - current.length, before.words.length - (opts.minWords ?? 1));
    if (before !== undefined && take > 0) {
      const kept = before.words.slice(0, -take);
      current = [...before.words.slice(-take), ...current];
      lines[lines.length - 1] = { startMs: before.startMs, endMs: kept.at(-1)?.endMs ?? before.endMs, words: kept };
    }
    endings.push(ending);
    ending = "cap";
    lines.push({
      startMs: current[0]?.startMs ?? 0,
      // The line holds until its LAST word ends, not until the next line starts:
      // otherwise it vanishes on the word still being read.
      endMs: current.at(-1)?.endMs ?? 0,
      words: current,
    });
    current = [];
  };

  for (const cue of joinFragments(cues)) {
    const previous = current.at(-1);
    const gap = previous === undefined ? 0 : cue.startMs - previous.endMs;
    const wouldOverflow = current.length >= maxWords
      || (current.length > 0 && chars([...current, cue]) > maxChars);
    if (previous !== undefined && (wouldOverflow || gap >= maxGapMs)) {
      ending = gap >= maxGapMs ? "break" : "cap";
      flush();
    }
    current.push(cue);
    if (TERMINAL.test(cue.text)) {
      ending = "break";
      flush();
    }
  }
  flush();

  return holdIntoSilence(joinUnreadable(lines, endings, maxWords, maxChars, opts), opts);
}

/** A line still under its floor holds into the silence after it, to the floor or 80 ms before the next line (quality plan 2, D). */
const NEXT_LINE_GAP_MS = 80;
function holdIntoSilence(lines: ReadonlyArray<CaptionLine>, opts: LineOptions): CaptionLine[] {
  return lines.map((l, i) => {
    const next = lines[i + 1];
    const floor = holdFloorMs(l.words.length, opts);
    if (next === undefined || l.endMs - l.startMs >= floor) return l;
    return { ...l, endMs: Math.max(l.endMs, Math.min(l.startMs + floor, next.startMs - NEXT_LINE_GAP_MS)) };
  });
}

/**
 * A dark plate behind every caption line. A text shadow alone left captions unread over
 * busy, bright or lettered pictures (run_mxkait9n). .75: a dimmed (.55 white) word over
 * it still passes the pixel check's 3:1 on a white picture.
 */
export const CAPTION_BACKING =
  "background: rgba(0,0,0,.75); padding: 0 .3em; border-radius: .15em; " +
  "-webkit-box-decoration-break: clone; box-decoration-break: clone;";
