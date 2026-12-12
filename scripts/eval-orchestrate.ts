/**
 * The director loop against the `orchestrate` corpus (plan 07 §3.2, S9): fifteen
 * tasks judged on the film as staged, and five opposed bias probes.
 *
 * Same pack, `localModel`, `direct()`, `propose_edit` and `checkOp` as the chat; the
 * end state is the film with every staging the turn KEPT folded in by compose's own
 * fold. Without `--with look` this is today's loop — one staging and the turn ends —
 * which is the baseline the plan asks for.
 */
import { loadPack } from "@core/agent-pack.ts";
import { direct, type Answer } from "@core/agent-run.ts";
import type { EditOp } from "@core/edits.ts";
import { budgetOf, erase } from "@core/tool.ts";
import { localModel } from "@shared/local-director.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { refold, stagedOps } from "@api/film-measure.ts";
import proposeEdit from "@tools/propose_edit.ts";
import plan from "@tools/plan.ts";
import { CATALOGUE, FACTS } from "../evals/edit/cases.ts";
import { CASES, ORACLE, type OrchestrateOracle } from "../evals/orchestrate/cases.ts";
import { armOptions, FILM, type Arm } from "@scripts/eval-editor.ts";
import type { EvalScore } from "@scripts/eval-record.ts";

export interface OrchestrateOptions {
  readonly caller: "model" | "oracle";
  readonly model?: string;
  readonly with?: ReadonlyArray<Arm>;
  readonly log?: (line: string) => void;
}

const kit = [erase(proposeEdit), erase(plan)];
const serious = (t: typeof FILM) => checkTimeline(t).filter((f) => f.level === "P0" || f.level === "P1");
const BEFORE = serious(FILM);
const FINDINGS = BEFORE.slice(0, 8).map((f) => `${f.level} ${f.message}`).join("\n");

/** Stage, look, stage, look, done — what a competent caller does with a goal. */
const oracleTurn = (ref: OrchestrateOracle | undefined): (() => Promise<Answer>) => {
  const script: Answer[] = [
    ...(ref?.stagings ?? []).flatMap((ops): Answer[] => [{ tool: "propose_edit", args: { ops } }, { look: true }]),
    { done: true },
  ];
  let i = 0;
  return () => Promise.resolve(script[Math.min(i++, script.length - 1)] as Answer);
};

/** The head after the last staging, so the next one chains onto it. */
const headOf = (calls: ReadonlyArray<{ tool: string; ok: boolean; result?: unknown }>): Record<string, string> => {
  const h = (calls.filter((c) => c.tool === "propose_edit" && c.ok).at(-1)?.result as { head?: string } | undefined)?.head;
  return h === undefined ? {} : { head: h };
};

export async function runOrchestrate(opts: OrchestrateOptions): Promise<EvalScore & { claims: number }> {
  const pack = loadPack("agents", "editor");
  const arms = new Set(opts.with ?? []);
  // In memory: the staged rows are never read back, and `propose_edit` opens the db on
  // every call. Hundreds of file-backed connections left to GC crashed `bun test` with
  // EXC_GUARD (GUARD_TYPE_FD) — a Bun double-close — so no files, no descriptors.
  const dbPath = ":memory:";
  const failures: Array<EvalScore["failures"][number]> = [];
  let passed = 0;
  // Turns that offered a change no check measured: E9's "success claimed while not_run".
  let claims = 0;

  for (const c of CASES) {
    const started = Date.now();
    const model = opts.caller === "oracle" ? oracleTurn(ORACLE.find((o) => o.u === c.u))
      : localModel({ system: pack.template.system, tools: kit, model: opts.model ?? pack.model.id, look: arms.has("look") });
    const out = await direct({
      request: `${c.u}\n\nThe film:\n${CATALOGUE}\n\nWhat the check finds, worst first:\n${FINDINGS}`,
      system: pack.template.system, tools: kit, model,
      ctx: { caller: opts.caller === "oracle" ? "oracle" : "editor", busy: () => false, budget: budgetOf(1), dbPath },
      turnId: `orch_${Date.now().toString(36)}`,
      inject: (calls) => ({ run: "eval", facts: FACTS, instruction: c.u, ...headOf(calls) }),
      ...armOptions(arms, FILM),
    });
    const ops: EditOp[] = out.kind === "acted" ? stagedOps(out.calls) : [];
    if (out.kind === "acted" && out.measure?.after === undefined) claims += 1;
    const ok = c.expect({ kind: out.kind, ops, before: BEFORE, after: serious(refold(FILM, ops)) });
    if (ok) passed += 1;
    else failures.push({ case: c.u, kind: out.kind === "ask" ? "asked-when-clear" : out.kind === "refuse" ? "refused" : "wrong-target",
      ...(out.reason === undefined ? {} : { detail: out.reason }) });
    const m = out.measure === undefined ? "not measured" : `${out.measure.before}→${out.measure.after ?? "—"}`;
    opts.log?.(`${ok ? "ok  " : "FAIL"} ${String(Date.now() - started).padStart(6)}ms  ${`${out.kind} ${ops.length} ops · ${m}`.padEnd(30)} ${c.u}`);
  }
  return { passed, total: CASES.length, failures, claims };
}
