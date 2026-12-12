/**
 * The single place in the tree that spawns a subprocess. `.dependency-cruiser.cjs`
 * forbids spawning anywhere else, so ffmpeg and the Python MLX sidecars (ADR 0002) all
 * come through here and get the same timeout, abort and error handling.
 */
import { installHandlers, track, untrack } from "@core/children.ts";

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface CommandOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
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

  // Held outside the try so the finally can untrack it however this ends.
  let spawned: { kill(signal?: number | NodeJS.Signals): void } | undefined;

  try {
    // exactOptionalPropertyTypes: an absent key and an explicit `undefined` differ.
    installHandlers();
    const proc = Bun.spawn([cmd, ...args], {
      ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
      ...(opts.env === undefined ? {} : { env: { ...process.env, ...opts.env } }),
      stdin: opts.stdin === undefined ? "ignore" : new TextEncoder().encode(opts.stdin),
      stdout: "pipe",
      stderr: "pipe",
      signal: controller.signal,
    });
    spawned = proc;
    track(proc);

    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);

    return { code, stdout, stderr };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
    if (spawned !== undefined) untrack(spawned);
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

/** A line of the sidecar protocol (ADR 0002). `result` carries the stage's own fields. */
export type SidecarEvent =
  | { readonly type: "ready"; readonly loadMs: number }
  | { readonly type: "fatal"; readonly error: string }
  | ({ readonly type: "result"; readonly unitId: string } & (
      | { readonly ok: true; readonly durationMs: number; readonly [k: string]: unknown }
      | { readonly ok: false; readonly error: string }
    ));

/** How many stderr lines an unexplained exit carries in its error. */
const TAIL = 40;

export interface JsonlOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  /** Model chatter. The sidecar keeps stdout clean, so stderr is purely diagnostic. */
  readonly onLog?: (line: string) => void;
}

/**
 * Spawn a sidecar once for a whole batch, stream jobs in and events out.
 *
 * Yields each result as it arrives rather than collecting: the caller persists
 * incrementally, so a crash at image 117 of 180 loses image 117 and nothing else.
 */
export async function* streamJsonl(
  cmd: string,
  args: ReadonlyArray<string>,
  jobs: ReadonlyArray<unknown>,
  opts: JsonlOptions = {},
): AsyncGenerator<SidecarEvent> {
  installHandlers();
  const proc = Bun.spawn([cmd, ...args], {
    ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
    ...(opts.env === undefined ? {} : { env: { ...process.env, ...opts.env } }),
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    ...(opts.signal === undefined ? {} : { signal: opts.signal }),
  });
  track(proc);

  // Read as it arrives (06 S3): a sidecar that loads or analyses for minutes must be
  // seen doing so, not heard from after the last result. The tail goes into the error
  // of an unexplained exit, which is otherwise only a number.
  const tail: string[] = [];
  const stderr = (async () => {
    let partial = "";
    const decoder = new TextDecoder();
    const take = (line: string) => {
      if (line === "") return;
      tail.push(line);
      if (tail.length > TAIL) tail.shift();
      opts.onLog?.(line);
    };
    for await (const bytes of proc.stderr) {
      const lines = (partial + decoder.decode(bytes as Uint8Array, { stream: true })).split(/\r\n|\r|\n/u);
      partial = lines.pop() ?? "";
      lines.forEach(take);
    }
    take(partial);
  })();

  const writer = proc.stdin;
  for (const job of jobs) writer.write(`${JSON.stringify(job)}\n`);
  await writer.end();

  let buffered = "";
  let reportedFatal = false;
  for await (const bytes of proc.stdout) {
    buffered += new TextDecoder().decode(bytes as Uint8Array);
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim() === "") continue;
      const event = JSON.parse(line) as SidecarEvent;
      if (event.type === "fatal") reportedFatal = true;
      yield event;
    }
  }
  if (buffered.trim() !== "") {
    const event = JSON.parse(buffered) as SidecarEvent;
    if (event.type === "fatal") reportedFatal = true;
    yield event;
  }

  await stderr;
  untrack(proc);
  const code = await proc.exited;
  // A sidecar that explained itself has already said more than an exit code can. Throwing
  // on top would bury the structured reason under "exited non-zero". Only an UNEXPLAINED
  // crash becomes an exception.
  if (code !== 0 && !reportedFatal) {
    throw new CommandError(cmd, {
      code, stdout: "",
      stderr: `sidecar exited ${code} without reporting a reason${tail.length === 0 ? "" : `; last stderr:\n${tail.join("\n")}`}`,
    });
  }
}

