/**
 * One view of why a film looks the way it does.
 *
 * Everything needed to answer that is already recorded — the brief, the era, the
 * pack hashes, every model call, the stage timings, the findings, the file itself —
 * across five commands and three tables. Joining them in your head is a skill nobody
 * should need, and it is why a bad film gets shrugged at instead of diagnosed.
 *
 * Pure, and handed its facts: gathering them is a database's job and shaping them is
 * this one's, and a reader of this file should be able to see the whole answer
 * without knowing any SQL.
 */
export interface RunFacts {
  readonly runId: string;
  readonly topic: string;
  readonly profileId: string;
  /** The brief's own notes: what the sentence decided before anything ran. */
  readonly notes: ReadonlyArray<string>;
  readonly calls: ReadonlyArray<{
    stage: string; purpose: string; model: string; durationMs: number;
    instructionHash?: string | null; promptHash?: string | null;
  }>;
  readonly stages: ReadonlyArray<{
    stage: string; providerId: string; produced: number; reused: number; durationMs: number;
    /** The sidecar's own figure. `ps` RSS lies about MLX, so this is the only one. */
    peakMemoryGB?: number | undefined;
  }>;
  readonly findings: ReadonlyArray<{ level: string; rule: string; message: string }>;
  readonly video?: {
    durationMs: number; width: number; height: number; peakDb?: number | undefined;
  } | undefined;
}

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

export function explainRun(f: RunFacts): string {
  const out: string[] = [`${f.runId} · ${f.profileId}`, "", `  "${f.topic}"`, ""];

  if (f.notes.length > 0) {
    out.push("decided before the run:");
    for (const n of f.notes) out.push(`  · ${n}`);
    out.push("");
  }

  out.push("model calls:");
  if (f.calls.length === 0) {
    out.push("  none — no model calls, so this was a fixture or mock run");
  } else {
    const w = Math.max(...f.calls.map((c) => c.purpose.length));
    for (const c of f.calls) {
      out.push(
        `  ${c.stage.padEnd(8)} ${c.purpose.padEnd(w)}  ${secs(c.durationMs).padStart(7)}  ` +
        `${c.model}  instruction ${(c.instructionHash ?? "not recorded").slice(0, 8)}`,
      );
    }
  }
  out.push("");

  // Worst first: the question behind "where did forty minutes go" is always which
  // stage, and a table in pipeline order buries the answer in the middle.
  out.push("where the time went:");
  for (const s of [...f.stages].sort((a, b) => b.durationMs - a.durationMs)) {
    // Absent, not zero: "this run did not measure it" and "it used no memory" are
    // different claims and only one of them is ever true.
    const peak = s.peakMemoryGB === undefined ? "" : `  peak ${s.peakMemoryGB.toFixed(1)} GB`;
    out.push(
      `  ${s.stage.padEnd(8)} ${secs(s.durationMs).padStart(8)}  ` +
      `${s.produced} made, ${s.reused} reused  [${s.providerId}]${peak}`,
    );
  }
  out.push("");

  out.push("the file:");
  out.push(f.video === undefined
    ? "  no video — this run never reached a render"
    // "not measured" rather than "?": a question mark reads as a missing value in
    // the file, when it means nobody looked.
    : `  ${secs(f.video.durationMs)}  ${f.video.width}x${f.video.height}  ` +
      (f.video.peakDb === undefined
        ? "audio not measured"
        : `audio ${f.video.peakDb} dB peak`));
  out.push("");

  out.push("what the check says:");
  if (f.findings.length === 0) {
    out.push("  nothing it can see.");
  } else {
    for (const x of f.findings) out.push(`  ${x.level.padEnd(4)} ${x.rule.padEnd(20)} ${x.message}`);
  }
  // Always, not only when clean. A list of findings reads as the full account of
  // what is wrong, and every rule here measures time or text — tonight's worst
  // fault was men in hard hats building a Roman aqueduct, and it passed.
  out.push("");
  out.push("  it cannot see a picture: period, subject and whether an image matches");
  out.push("  its beat are invisible to every rule. Open a frame.");
  out.push("");

  return out.join("\n");
}
