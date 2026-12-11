/**
 * One run, step by step: stage → unit → model call, in the order it happened.
 *
 * `trace`, `trace --llm` and `explain` each read one table, so debugging a run meant
 * running all three and joining them by eye. This joins them. The reader is an
 * agent asked "why did this fail / take so long": the first failure, the slowest
 * step and the command for full detail come first, before any of the tree.
 *
 * Pure, and handed its facts — the command gathers them (timeline-command.ts).
 * No new table: every line here is a row ADR 0010 already keeps.
 */
import {
  originLine, turnSteps, type RunOrigin, type TimelineStep, type TurnCallFact,
} from "@cli/timeline-steps.ts";
export interface TimelineFacts {
  readonly runId: string;
  readonly topic: string;
  readonly profileId: string;
  readonly startedAt: number;
  readonly stages: ReadonlyArray<{
    stage: string; seq: number; providerId: string; planned: number; reused: number;
    produced: number; failed: number; durationMs: number; startedAt: number;
  }>;
  readonly units: ReadonlyArray<{
    stage: string; unitId: string; providerId: string; ok: boolean; reused: boolean;
    durationMs: number; endedAt: number; error: string | null;
  }>;
  readonly calls: ReadonlyArray<{
    stage: string; unitId: string; purpose: string; model: string; seq: number;
    durationMs: number; endedAt: number;
  }>;
  /** Director tool calls that concern this run, and the origin node's turn. */
  readonly turns?: ReadonlyArray<TurnCallFact>;
  readonly origin?: RunOrigin;
}

export function timelineSteps(f: TimelineFacts): TimelineStep[] {
  const at = (endedAt: number, durationMs: number): number => endedAt - durationMs - f.startedAt;
  const turns = turnSteps(f.turns ?? [], f.startedAt);
  const steps: TimelineStep[] = [...turns.before];
  const known = new Set(f.stages.map((s) => s.stage));

  const callsOf = (stage: string, unitId: string | undefined, depth: number): void => {
    for (const c of f.calls) {
      if (c.stage !== stage || (unitId !== undefined && c.unitId !== unitId)) continue;
      steps.push({
        depth, kind: "call", name: c.purpose, atMs: at(c.endedAt, c.durationMs),
        durationMs: c.durationMs, ok: true, detail: c.model,
        // "-" is how a call outside any unit is filed (the brief's era call).
        next: `avs trace --llm --run ${f.runId}${c.unitId === "-" ? "" : ` --unit ${c.unitId}`} --full`,
      });
    }
  };

  // Calls under a stage that has no stage_runs row ran before the pipeline (the
  // brief's era call). They lead the timeline, grouped by the stage they name.
  const orphans = [...new Set(f.calls.filter((c) => !known.has(c.stage)).map((c) => c.stage))];
  for (const stage of orphans) {
    const cs = f.calls.filter((c) => c.stage === stage);
    const first = Math.min(...cs.map((c) => at(c.endedAt, c.durationMs)));
    const total = cs.reduce((n, c) => n + c.durationMs, 0);
    steps.push({ depth: 0, kind: "stage", name: stage, atMs: first, durationMs: total, ok: true, detail: "before the pipeline" });
    callsOf(stage, undefined, 1);
  }

  // Topo order, never start time: mock stages share a millisecond (schema.ts, seq).
  for (const s of [...f.stages].sort((a, b) => a.seq - b.seq)) {
    steps.push({
      depth: 0, kind: "stage", name: s.stage, atMs: s.startedAt - f.startedAt,
      durationMs: s.durationMs, ok: s.failed === 0,
      detail: `${s.providerId}  ${s.produced} produced · ${s.reused} reused · ${s.failed} failed`,
    });
    const units = f.units.filter((u) => u.stage === s.stage);
    const reused = units.filter((u) => u.reused).length;
    if (reused > 0) {
      steps.push({
        depth: 1, kind: "reused", name: `${reused} unit${reused === 1 ? "" : "s"} reused`,
        atMs: s.startedAt - f.startedAt, durationMs: 0, ok: true, detail: "content hash unchanged",
      });
    }
    const fresh = units.filter((u) => !u.reused)
      .sort((a, b) => a.endedAt - a.durationMs - (b.endedAt - b.durationMs));
    for (const u of fresh) {
      steps.push({
        depth: 1, kind: "unit", name: u.unitId, atMs: at(u.endedAt, u.durationMs),
        durationMs: u.durationMs, ok: u.ok,
        detail: u.ok ? u.providerId : `${u.providerId}  error: ${u.error ?? "(no message)"}`,
        next: `avs trace --run ${f.runId} --unit ${u.unitId}`,
      });
      callsOf(s.stage, u.unitId, 2);
    }
    // Calls whose unit left no artifact (it failed before writing one) stay visible.
    const owned = new Set(fresh.map((u) => u.unitId));
    for (const c of f.calls.filter((c) => c.stage === s.stage && !owned.has(c.unitId))) {
      callsOf(s.stage, c.unitId, 1);
      owned.add(c.unitId);
    }
  }
  return [...steps, ...turns.after];
}

export interface TimelineOptions { failedOnly?: boolean; json?: boolean }

const secs = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;
/** A call made before the run row was written is negative: "-4.9s", never "+-4.9s". */
const offset = (ms: number): string => `${ms < 0 ? "" : "+"}${secs(ms)}`;

export function renderTimeline(f: TimelineFacts, opts: TimelineOptions): string {
  const all = timelineSteps(f);
  if (opts.json === true) return `${JSON.stringify({ runId: f.runId, steps: all }, null, 2)}\n`;

  const out = [`${f.runId} · ${f.profileId} · "${f.topic}"`, originLine(f.origin)];
  const fail = all.find((s) => s.kind === "unit" && !s.ok);
  out.push(fail === undefined
    ? "first failure  no failures"
    : `first failure  ${fail.name} at ${offset(fail.atMs)}  ${fail.detail}  → ${fail.next ?? ""}`);
  const leaves = all.filter((s) => s.kind === "unit" || s.kind === "call");
  const slow = leaves.reduce<TimelineStep | undefined>((m, s) => (m === undefined || s.durationMs > m.durationMs ? s : m), undefined);
  if (slow !== undefined) out.push(`slowest        ${slow.kind} ${slow.name}  ${secs(slow.durationMs)}  → ${slow.next ?? ""}`);
  out.push("");

  const shown = opts.failedOnly === true ? failurePath(all) : all;
  for (const s of shown) {
    const mark = s.kind === "reused" ? "↺" : s.ok ? "✓" : "✖";
    const hint = s.next === undefined ? "" : `  → ${s.next}`;
    out.push(
      `${offset(s.atMs).padStart(9)} ${secs(s.durationMs).padStart(7)}  ${mark} ` +
      `${"  ".repeat(s.depth)}${s.kind === "call" || s.kind === "tool" || s.kind === "turn" ? `${s.kind} ` : ""}${s.name}  ${s.detail}${hint}`.trimEnd(),
    );
  }
  return `${out.join("\n")}\n`;
}

/** Failing units, the stage each sits in, and the calls each made. */
function failurePath(all: ReadonlyArray<TimelineStep>): TimelineStep[] {
  const keep: TimelineStep[] = [];
  let stage: TimelineStep | undefined;
  let inFailedUnit = false;
  for (const s of all) {
    if (s.depth === 0) { stage = s; inFailedUnit = false; continue; }
    if (s.kind === "unit") inFailedUnit = !s.ok;
    if (s.kind === "unit" || s.kind === "tool" ? !s.ok : inFailedUnit && s.kind === "call") {
      if (stage !== undefined && !keep.includes(stage)) keep.push(stage);
      keep.push(s);
    }
  }
  return keep;
}
