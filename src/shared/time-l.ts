/**
 * Reading a command run under macOS `/usr/bin/time -l`: its own last words,
 * without the block `time` appends.
 * ponytail: `time -l` is macOS's; this repo runs on one M4.
 */
export function lastWords(stderr: string): string {
  const lines = stderr.split("\n").map((l) => l.trim()).filter(Boolean);
  const end = lines.findIndex((l) => /^[\d.]+ real\b/u.test(l));
  return lines.slice(0, end < 0 ? undefined : end).slice(-3).join(" | ") || "(no output)";
}
