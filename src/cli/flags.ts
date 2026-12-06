/**
 * `--key value`, and `--key` on its own meaning true.
 *
 * It used to read arguments strictly in pairs, so a flag with no value was
 * dropped without a word: `avs check-film --json` printed the human table.
 * `trace` worked only because it stripped its bare flags by hand first — a
 * dance every new command had to remember, and the first command that forgot
 * shipped broken.
 *
 * A value beginning with `-` is still a value when it parses as a number, so
 * `--gain -6` is a gain of minus six rather than a flag called `6`.
 */
export function parseFlags(args: ReadonlyArray<string>): Record<string, string> {
  const flags: Record<string, string> = {};

  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key?.startsWith("--") !== true) continue;

    const next = args[i + 1];
    const isValue = next !== undefined
      && (!next.startsWith("--") || Number.isFinite(Number(next)));
    flags[key.slice(2)] = isValue ? (next as string) : "true";
    if (isValue) i++;
  }

  return flags;
}
