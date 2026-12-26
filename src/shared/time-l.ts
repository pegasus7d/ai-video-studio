/**
 * Reading a command run under macOS `/usr/bin/time -l`: its peak memory, and its own last
 * words without the block `time` appends.
 * ponytail: `time -l` is macOS's; this repo runs on one M4.
 */
export function lastWords(stderr: string): string {
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
  const end = lines.findIndex((l) => /^[\d.]+ real\b/u.test(l));
  return lines.slice(0, end < 0 ? undefined : end).slice(-3).join(" | ") || "(no output)";
}

/** "<bytes>  peak memory footprint" — counts Metal's unified memory, which RSS does not. */
export const peakGB = (stderr: string): number | undefined => {
  const m = /(\d+)\s+peak memory footprint/u.exec(stderr);
  return m === null ? undefined : Math.round((Number(m[1]) / 1e9) * 1000) / 1000;
};
