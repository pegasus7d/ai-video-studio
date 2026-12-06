/**
 * The single place in the tree that spawns a subprocess. `.dependency-cruiser.cjs`
 * forbids spawning anywhere else, so ffmpeg and the Python MLX sidecars (ADR 0002) all
 * come through here and get the same timeout, abort and error handling.
 */

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface CommandOptions {
  readonly cwd?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly stdin?: string;
}

export class CommandError extends Error {
  constructor(
    readonly command: string,
    readonly result: CommandResult,
  ) {
    const detail = result.stderr.trim() || result.stdout.trim() || "(no output)";
    super(`${command} exited ${result.code}: ${detail.slice(0, 2000)}`);
    this.name = "CommandError";
  }
}

export async function runCommand(
  cmd: string,
  args: ReadonlyArray<string>,
  opts: CommandOptions = {},
): Promise<CommandResult> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });

  const timer =
    opts.timeoutMs === undefined ? undefined : setTimeout(() => controller.abort(), opts.timeoutMs);

  try {
    // exactOptionalPropertyTypes: an absent key and an explicit `undefined` differ.
    const proc = Bun.spawn([cmd, ...args], {
      ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
      stdin: opts.stdin === undefined ? "ignore" : new TextEncoder().encode(opts.stdin),
      stdout: "pipe",
      stderr: "pipe",
      signal: controller.signal,
    });

    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    return { code, stdout, stderr };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}

/** Same, but a non-zero exit is an error — the common case for ffmpeg. */
export async function runOrThrow(
  cmd: string,
  args: ReadonlyArray<string>,
  opts: CommandOptions = {},
): Promise<CommandResult> {
  const result = await runCommand(cmd, args, opts);
  if (result.code !== 0) throw new CommandError(cmd, result);
  return result;
}
