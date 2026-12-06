/**
 * Spawning, for a process we FEED rather than one we wait for.
 *
 * Its own file beside `sidecar.ts` rather than inside it: that file was at the
 * 200-line budget, and the two are different shapes of the same job. Everything
 * there is batch — arguments in, output collected, done. This is a long-lived
 * process receiving frames one at a time over minutes.
 *
 * Still in core/, because spawning belongs in one place where its failure modes
 * are handled once.
 */
/**
 * A browser render produces frames one at a time over minutes, and each must go
 * somewhere immediately. Writing them to disk first is not an option worth having:
 * 1080p PNGs at 30fps are several gigabytes a minute, for pixels that exist only
 * to be handed to ffmpeg.
 */
export interface PipedProcess {
  write(bytes: Uint8Array): Promise<void>;
  /** Close stdin and wait for the process to exit; rejects on a non-zero exit. */
  end(): Promise<void>;
}

export function spawnStdinPipe(
  command: string, args: ReadonlyArray<string>, onStderr?: (line: string) => void,
): PipedProcess {
  const child = Bun.spawn([command, ...args], {
    stdin: "pipe", stdout: "ignore", stderr: onStderr === undefined ? "ignore" : "pipe",
  });

  if (onStderr !== undefined && child.stderr !== undefined) {
    void (async () => {
      // ffmpeg's progress and its complaints both arrive here. A render that fails
      // at frame 4000 should say why, not just exit non-zero.
      for await (const chunk of child.stderr as ReadableStream<Uint8Array>) {
        for (const line of new TextDecoder().decode(chunk).split("\n")) {
          if (line.trim() !== "") onStderr(line.trim());
        }
      }
    })();
  }

  const stdin = child.stdin;
  return {
    async write(bytes) {
      stdin.write(bytes);
      // Backpressure: without it, a fast browser outruns ffmpeg and the frames
      // queue in memory until the process is killed for it.
      await stdin.flush();
    },
    async end() {
      await stdin.end();
      const code = await child.exited;
      if (code !== 0) throw new Error(`${command} exited ${code}`);
    },
  };
}
