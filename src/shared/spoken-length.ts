/**
 * A target length, written the way someone would say it.
 *
 * The script prompt interpolated the raw number of minutes, so a ten-second reel
 * asked the model to "outline a 0.16666666666666666-minute narrated
 * documentary". Found by reading the debug trace of a real run, which is exactly
 * what the trace is for: the one number in that prompt that decides the length
 * was the one rendered unreadable.
 */
export function spokenLength(minutes: number): string {
  const seconds = Math.round(minutes * 60);
  if (seconds < 120 && seconds % 60 !== 0) return `${seconds}-second`;
  if (seconds < 60) return `${seconds}-second`;
  return `${Math.round(seconds / 60)}-minute`;
}

/** How far either side of the target a script may land and still be the length asked for. */
export const LENGTH_TOLERANCE = 0.15;

/**
 * Words for a length, as a target with a band, not a ceiling.
 *
 * The section prompt said "at most 75 words ... a short section is correct", and a
 * "1-minute" rocket film came back 77 words — 39 s. A ceiling is read as permission.
 * No floor per section either: `max(60, …)` asked a ten-second film for 120 words.
 */
export function wordBudget(minutes: number, wordsPerMinute: number, sections: number): {
  target: number; perSection: number; min: number; max: number;
} {
  const target = Math.round(minutes * wordsPerMinute);
  return {
    target,
    perSection: Math.round(target / Math.max(1, sections)),
    min: Math.round(target * (1 - LENGTH_TOLERANCE)),
    max: Math.round(target * (1 + LENGTH_TOLERANCE)),
  };
}

/**
 * What kind of video the narration is for: its length and — only when the run names
 * one — its genre. Every prompt used to say "documentary"; this tool makes explainers,
 * how-tos, demos and shorts, so the kind is a parameter, not a habit.
 *
 * Not the canvas shape: it is not in the script's input hash, so a prompt that named
 * it would let a vertical re-render reuse a script written "for 16:9". Shape is the
 * pictures' business; the same words serve both.
 */
export function videoKind(o: { minutes: number; genre: string }): string {
  const genre = o.genre.trim() === "" ? "video" : o.genre.trim();
  return `${spokenLength(o.minutes)} narrated ${genre}`;
}
