import type { Segment, TimelineV1 as Timeline } from "@core/timeline.ts";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";
import { line, readingWords, THRESHOLDS, type FilmFinding } from "@shared/film-check/rules.ts";

/**
 * Whether the words can be read, and whether the film makes a sound.
 *
 * Split from the shot rules at the 200-line budget, and they are a different
 * subject anyway: one is about the picture, this is about what is laid over
 * and under it.
 *
 * Judged on LINES, not cues, because a line is what a person reads — the same
 * grouping the renderer uses, so the check and the picture cannot disagree
 * about what was on screen.
 */
export function captions(seg: Segment): FilmFinding[] {
  const lines = groupIntoLines(seg.captions, {});
  const out: FilmFinding[] = [];
  const c = THRESHOLDS.captions;

  const first = lines[0];
  if (first !== undefined && first.startMs < c.startFloorMs) {
    // captions.md: a caption already there when the film starts reads as part
    // of the player, not part of the film.
    out.push({
      rule: "caption_at_zero", level: "P2", atMs: first.startMs,
      measured: { startMs: first.startMs }, floor: { startFloorMs: c.startFloorMs },
      message: line(first.startMs, undefined,
        "the first caption is already on screen at zero",
        `start the narration ${c.startFloorMs}ms in`),
    });
  }

  for (const l of lines) {
    const words = l.words.reduce((n, w) => n + readingWords(w.text), 0);
    const chars = l.words.map((w) => w.text).join(" ").length;
    const shown = l.endMs - l.startMs;
    // craftAudit's floors: 0.4s for two words or fewer, otherwise three
    // quarters of (0.5s + 0.3s a word).
    const floor = words <= 2
      ? c.shortLineMs
      : Math.round(c.holdFraction * (c.holdBaseMs + c.holdPerWordMs * words));

    // The last line is exempt: nothing follows it to join, and its shortness
    // is `last_line_short`, whose fix is to hold the final shot. Everything
    // else is still worth reporting even though the grouper now merges what it
    // can — a line that survives at the word or character cap means the
    // NARRATION is faster than anyone can read, and that is fixable upstream.
    const isLast = l === lines.at(-1);
    if (shown < floor && !isLast) {
      out.push({
        rule: "caption_flash", level: "P2", atMs: l.startMs,
        measured: { shownMs: shown, words }, floor: { holdMs: floor },
        message: line(l.startMs, undefined,
          `"${l.words.map((w) => w.text).join(" ")}" is on screen ${shown}ms`,
          words >= c.maxWords || chars >= c.maxChars
            // Already a full line, so joining is not available: the speech
            // itself is faster than the reading floor.
            ? `needs ${floor}ms — the narration is too fast here, say less`
            : `hold it ${floor}ms, or join it to the line beside it`),
      });
    }
    if (words > c.maxWords || chars > c.maxChars) {
      out.push({
        rule: "caption_overfull", level: "P2", atMs: l.startMs,
        measured: { words, chars }, floor: { maxWords: c.maxWords, maxChars: c.maxChars },
        message: line(l.startMs, undefined,
          `${words} words on one line`,
          "break it earlier — cut words, never shrink the type"),
      });
    }
  }

  const last = lines.at(-1);
  if (last !== undefined && last.endMs - last.startMs < c.lastLineMs) {
    // motion.md: the film's last line holds at least two seconds. It is the
    // one a viewer is still reading when the picture goes.
    out.push({
      rule: "last_line_short", level: "P1", atMs: last.startMs,
      measured: { shownMs: last.endMs - last.startMs }, floor: { lastLineMs: c.lastLineMs },
      message: line(last.startMs, undefined,
        `the last line holds ${last.endMs - last.startMs}ms`,
        `hold the final shot so it reads for ${c.lastLineMs}ms`),
    });
  }

  return out;
}

/**
 * sound.md: "the viewer notices a silent one before any frame."
 *
 * Two findings, not one: no audio at all is a broken film; no music under the
 * voice on a film over fifteen seconds is a missing decision.
 */
export function sound(timeline: Timeline): FilmFinding[] {
  const total = timeline.segments.reduce((n, s) => n + s.durationMs, 0);
  if (timeline.audio.length === 0) {
    return [{
      rule: "film_silent", level: "P1", atMs: 0,
      measured: { tracks: 0 }, floor: { tracks: 1 },
      message: line(0, undefined,
        "the film has no sound at all",
        "a viewer notices silence before they notice any frame"),
    }];
  }
  if (total > THRESHOLDS.film.silentMs && !timeline.audio.some((t) => t.role === "music")) {
    return [{
      rule: "film_silent", level: "P2", atMs: 0,
      measured: { durationMs: total, musicTracks: 0 },
      floor: { silentMs: THRESHOLDS.film.silentMs },
      message: line(0, undefined,
        `${Math.round(total / 1000)}s of narration with no bed under it`,
        "add a music bed at about -17 dB"),
    }];
  }
  return [];
}
