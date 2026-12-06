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
