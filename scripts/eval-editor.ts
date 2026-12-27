/**
 * The editor agent, through the real loop, against the frozen `edit` corpus.
 *
 * Every earlier round called `chat()` directly with a bespoke prompt. This one goes
 * through what SHIPS — the pack, `localModel`, `direct()`, `propose_edit`, `checkOp`
 * — so the number is about the product rather than about a script. That is the whole
 * point of the harness: round one, two and three differed by harness, not by model,
 * and gave 30%, 15% and 85%.
 *
 * The oracle caller plays `evals/edit/oracle.json` through the SAME loop and tools
 * (plan 07 E9): it must score 20/20, and anything less is a bug in a tool, a schema
 * or a predicate — never a fact about a model.
 *
 * Run it through `bun run eval edit`.
 */
import { loadPack } from "@core/agent-pack.ts";
import { direct, type Answer, type DirectResult } from "@core/agent-run.ts";
import { decisionSchema } from "@core/decision.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import { budgetOf, erase } from "@core/tool.ts";
import { localModel } from "@shared/local-director.ts";
import proposeEdit from "@tools/propose_edit.ts";
import { join } from "node:path";
import {
  CASES, CATALOGUE, FACTS, ORACLE, type EditOpLike, type OracleAnswer,
} from "../evals/edit/cases.ts";
import { TimelineV1 } from "@core/timeline.ts";
import { readFileSync } from "node:fs";
import { askNamesOne, repairEdit } from "@shared/edit-repair.ts";
import type { recorder } from "@api/turn-events.ts";
import { filmGoal } from "@api/film-measure.ts";
import type { EvalScore, FailureKind } from "@scripts/eval-record.ts";

/** One thing given away at a time, so the difference between rows names the layer (E9.3). */
export type Give = "tool" | "target" | "no-examples";
/** Loop v2's arms (plan 07 §4.5), added one at a time so each has its own row. */
/** `why`: the decision schema leads with a one-sentence reason (plan 07 S10, A/B before the UI reads it). */
export type Arm = "repair" | "look" | "bounce" | "why";
export const ARMS: ReadonlyArray<Arm> = ["repair", "look", "bounce", "why"];

export interface EditRunOptions {
  readonly caller: "model" | "oracle";
  readonly model?: string;
  readonly give?: Give;
  readonly with?: ReadonlyArray<Arm>;
  /** Override the reference answers: how a test seeds a broken one. */
  readonly oracle?: ReadonlyArray<OracleAnswer>;
  readonly only?: ReadonlyArray<string>;
  readonly log?: (line: string) => void;
  /** Hooks on each turn, by its id: how the `stream` corpus watches the same turns (S10). */
  readonly watch?: (turnId: string) => Pick<ReturnType<typeof recorder>, "onStart" | "onCall" | "close">;
}

const kit = [erase(proposeEdit)];
/** The corpus's film, for `--with look`: the measure folds staged ops into it. */
export const FILM = TimelineV1.parse(JSON.parse(readFileSync(join(import.meta.dir, "../evals/edit/fixtures/timeline.json"), "utf8")));

const asAnswer = (a: OracleAnswer | undefined): Answer =>
  a?.ask !== undefined ? { ask: a.ask } : { tool: "propose_edit", args: { ops: a?.ops ?? [] } };
/** What each arm adds to a turn: the same three lines for every corpus that runs edits. */
export const armOptions = (arms: ReadonlySet<Arm>, film: TimelineV1) => ({
  ...(arms.has("repair") ? { repair: (t: string, a: Record<string, unknown>) => repairEdit(t, a, FACTS) } : {}),
  ...(arms.has("look") ? { goal: filmGoal(film) } : {}),
  ...(arms.has("bounce") ? { vetAsk: (q: string) => askNamesOne(q, FACTS) } : {}),
});

/** The oracle acts, then looks, then is done — what a competent caller does under a goal. */
const oracleTurn = (a: OracleAnswer | undefined): (() => Promise<Answer>) => {
  const script: Answer[] = [asAnswer(a), { look: true }, { done: true }];
  let i = 0;
  return () => Promise.resolve(script[Math.min(i++, script.length - 1)] as Answer);
};

/** `--give target`: the shots the reference answer touches, resolved by code. */
const targetLine = (a: OracleAnswer | undefined): string => {
  const ids = [...new Set((a?.ops ?? []).map((o) => String(o.shot)))];
  return ids.length === 0 ? "" : `\n\nThe shots this is about: ${ids.join(", ")}.`;
};

/** `--give tool`: the schema offers no question and no "done" — the model only fills arguments. */
const toolOnly = (): JsonSchema => {
  const s = decisionSchema(kit);
  if (s.type !== "object") return s;
  const { ask: _a, done: _d, ...properties } = s.properties;
  return { ...s, properties, required: ["tool", "args"] };
};

/**
 * Why a case failed, from a closed list counted by code (E9.3). The order matters:
 * a refusal is checked first, because a turn that never staged anything has no ops
 * to call wrong.
 */
function classify(out: DirectResult, ops: ReadonlyArray<EditOpLike>, ref: OracleAnswer | undefined): FailureKind {
  if (out.kind === "refuse") return out.calls.some((c) => !c.ok) ? "refused" : "empty";
  if (out.kind === "ask") return "asked-when-clear";
  // ponytail: "shotgun" = more ops than the reference answer used; a per-shot
  // collateral check arrives with the preserve-set gate (S7).
  return ops.length > Math.max(1, ref?.ops?.length ?? 1) ? "shotgun" : "wrong-target";
}

export async function runEdit(opts: EditRunOptions): Promise<EvalScore> {
  const pack = loadPack("agents", "editor");
  const oracle = opts.oracle ?? ORACLE;
  const system = opts.give === "no-examples"
    ? pack.template.system.split("\nExamples:")[0]!.trim()
    : pack.template.system;
  const modelId = opts.model ?? pack.model.id;
  // In memory: the staged rows are never read back, and `propose_edit` opens the db on
  // every call. Hundreds of file-backed connections left to GC crashed `bun test` with
  // EXC_GUARD (GUARD_TYPE_FD) — a Bun double-close — so no files, no descriptors.
  const dbPath = ":memory:";

  const arms = new Set(opts.with ?? []);
  const look = arms.has("look");
  const cases = CASES.filter((c) => opts.only === undefined || opts.only.includes(c.u));
  const failures: Array<EvalScore["failures"][number]> = [];
  let passed = 0;

  for (const [i, c] of cases.entries()) {
    const ref = oracle.find((a) => a.u === c.u);
    const started = Date.now();
    const turnId = `eval_${started.toString(36)}_${i}`;
    const w = opts.watch?.(turnId);
    const model = opts.caller === "oracle" ? oracleTurn(ref)
      : localModel({
        system, tools: kit, model: modelId, look, why: arms.has("why"),
        ...(opts.give === "tool" ? { schema: toolOnly() } : {}),
      });
    const out = await direct({
      request: `${c.u}\n\nThe film:\n${CATALOGUE}${opts.give === "target" ? targetLine(ref) : ""}`,
      system, tools: kit, model,
      ctx: { caller: opts.caller === "oracle" ? "oracle" : "editor", busy: () => false, budget: budgetOf(1), dbPath,
        ...(w === undefined ? {} : { onCall: w.onCall }) },
      ...(w === undefined ? {} : { onStart: w.onStart }),
      turnId,
      // Three rounds, as shipped; a turn that must look after acting gets two more.
      maxCalls: look ? 5 : 3,
      // What the caller knows and the model must not have to transcribe.
      inject: { run: "eval", facts: FACTS, instruction: c.u },
      ...armOptions(arms, FILM),
    });

    // What the turn offers: every staging it kept. A final gate that took them off
    // leaves none, which is what a person would have been shown.
    const ops: EditOpLike[] = out.kind !== "acted" ? [] : out.calls
      .filter((x) => x.tool === "propose_edit" && x.ok)
      .flatMap((x) => ((x.args ?? {}) as { ops?: EditOpLike[] }).ops ?? []);
    const ask = out.question ?? "";
    w?.close({ kind: out.kind, ...(out.question === undefined ? {} : { question: out.question }) });
    const ok = c.expect(ops, ask);
    const refused = out.calls.filter((x) => !x.ok).at(-1);
    if (ok) passed += 1;
    else {
      failures.push({
        case: c.u, kind: classify(out, ops, ref),
        ...(refused === undefined ? {} : { detail: `${refused.code ?? "refused"}: ${refused.detail ?? ""}` }),
      });
    }
    const what = out.kind === "ask" ? `ASK "${ask.slice(0, 40)}…"` : `${out.kind} ${ops.length} ops`;
    opts.log?.(`${ok ? "ok  " : "FAIL"} ${String(Date.now() - started).padStart(6)}ms  ${what.padEnd(34)} ${c.u}`);
    // Said as it happens: a corpus failing on every row is stopped long before its summary.
    if (!ok) opts.log?.(`       ${out.calls.length} calls · ${out.reason ?? ""} · ${JSON.stringify(refused?.args ?? {}).slice(0, 200)} · ${refused?.detail ?? "nothing refused"}`);
  }
  return { passed, total: cases.length, failures };
}
