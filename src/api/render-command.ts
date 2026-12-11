/**
 * The argv for a render, built as a pure function so a test can assert it without
 * spawning anything.
 *
 * `supervise.ts` builds the argv for a fresh run inline; this is the re-render's, kept
 * separate because its shape is the thing most likely to be got wrong — forcing the
 * wrong stage silently reuses the old Timeline and changes nothing.
 */
export interface RedoArgs {
  readonly fromRun: string;
  readonly runId: string;
  readonly editsPath: string;
  /** The edit node rendered at, so the new run row can say where it came from. */
  readonly atNode?: string;
}

export function argvForRedo(args: RedoArgs): string[] {
  // compose, not render: compose is the stage the edits change. Forcing render alone
  // would reuse the cached Timeline and produce the same video.
  return [
    "run", "src/cli/index.ts", "redo", "compose",
    "--from-run", args.fromRun,
    "--run-id", args.runId,
    "--edits", args.editsPath,
    ...(args.atNode === undefined ? [] : ["--at-node", args.atNode]),
  ];
}
