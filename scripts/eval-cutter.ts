/**
 * The cutter agent, through the real loop, against the `clip-edit` corpus (S7).
 *
 * Same harness as `eval-editor.ts`: the pack, `localModel`, `direct()`, `propose_edit`
 * — now with `checkClipOps` and the preserve-set gate behind it. A case is scored on
 * the FILM the staged ops make, and a staged change to a clip the case is not about
 * is `collateral` even when the predicate holds (plan 07 §3.2: collateral 0).
 *
 * `--give one-pack` is the two-packs hypothesis run the other way once: the editor's
 * and the cutter's instructions and vocabularies in one prompt and one schema.
 *
 * Run it through `bun run eval clip-edit`.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPack } from "@core/agent-pack.ts";
import { direct, type Answer, type DirectResult } from "@core/agent-run.ts";
import { decisionSchema } from "@core/decision.ts";
import type { ClipOpInput } from "@core/clip-ops.ts";
import type { JsonSchema } from "@core/json-schema.ts";
import { budgetOf, erase } from "@core/tool.ts";
import { createDb } from "@core/db/client.ts";
import { applyClipOps } from "@shared/clip-apply.ts";
import { localModel } from "@shared/local-director.ts";
import { collateral } from "@shared/preserve-set.ts";
import proposeEdit from "@tools/propose_edit.ts";
import type { EvalScore, FailureKind } from "@scripts/eval-record.ts";
import { CASES, CATALOGUE, FILM, ORACLE, type ClipOracle } from "../evals/clip-edit/cases.ts";

export type CutterGive = "tool" | "target" | "no-examples" | "one-pack";

export interface CutterRunOptions {
  readonly caller: "model" | "oracle";
  readonly model?: string;
  readonly give?: CutterGive;
  readonly oracle?: ReadonlyArray<ClipOracle>;
  readonly only?: ReadonlyArray<string>;
  readonly log?: (line: string) => void;
}

const kit = [erase(proposeEdit)];

const asAnswer = (a: ClipOracle | undefined): Answer =>
  a?.ask !== undefined ? { ask: a.ask } : { tool: "propose_edit", args: { ops: a?.ops ?? [] } };

type Obj = Extract<JsonSchema, { type: "object" }>;
const opsOf = (s: JsonSchema) => ((s as Obj).properties["args"] as Obj).properties["ops"] as Extract<JsonSchema, { type: "array" }>;

/** The schema per ablation: clips only; no question (`tool`); or both vocabularies merged (`one-pack`). */
export function schemaFor(give: CutterGive | undefined): JsonSchema {
  const s = decisionSchema(kit, { vocabulary: "clips" }) as Obj;
  if (give === "tool") {
    const { ask: _a, done: _d, ...properties } = s.properties;
    return { ...s, properties, required: ["tool", "args"] };
  }
  if (give !== "one-pack") return s;
  const clips = opsOf(s).items as Obj;
  const shots = opsOf(decisionSchema(kit)).items as Obj;
  const names = (o: Obj) => (o.properties["op"] as unknown as { enum: string[] }).enum;
  const op = { type: "string" as const, enum: [...names(shots), ...names(clips)] };
  // A new object all the way down: the clip schema is a module constant, and assigning into
  // it would hand the merged vocabulary to every later caller.
  const args = s.properties["args"] as Obj;
  const ops = { ...opsOf(s), items: { ...clips, properties: { ...shots.properties, ...clips.properties, op } } };
  return { ...s, properties: { ...s.properties, args: { ...args, properties: { ...args.properties, ops } } } };
}

function classify(out: DirectResult, staged: boolean, stray: ReadonlyArray<string>): FailureKind {
  if (out.kind === "refuse") return out.calls.some((c) => !c.ok) ? "refused" : "empty";
  if (out.kind === "ask") return "asked-when-clear";
  return staged && stray.length > 0 ? "collateral" : "wrong-target";
}

export async function runCutter(opts: CutterRunOptions): Promise<EvalScore> {
  const cutter = loadPack("agents", "cutter").template.system;
  const system = opts.give === "no-examples" ? cutter.split("\nExamples:")[0]!.trim()
    : opts.give === "one-pack" ? `${loadPack("agents", "editor").template.system}\n\nOn a film of supplied clips instead:\n${cutter}`
    : cutter;
  const modelId = opts.model ?? loadPack("agents", "cutter").model.id;
  const schema = schemaFor(opts.give);
  const oracle = opts.oracle ?? ORACLE;
  const dbPath = join(mkdtempSync(join(tmpdir(), "eval-cutter-")), "m.db");
  createDb(dbPath);

  const cases = CASES.filter((c) => opts.only === undefined || opts.only.includes(c.u));
  const failures: Array<EvalScore["failures"][number]> = [];
  let passed = 0;
  for (const c of cases) {
    const ref = oracle.find((a) => a.u === c.u);
    const started = Date.now();
    const model = opts.caller === "oracle"
      ? (): Promise<Answer> => Promise.resolve(asAnswer(ref))
      : localModel({ system, tools: kit, model: modelId, schema });
    const out = await direct({
      request: `${c.u}\n\nThe film:\n${CATALOGUE}${opts.give === "target" ? `\n\nThe clips this is about: ${c.scope.join(", ")}.` : ""}`,
      system, tools: kit, model,
      ctx: { caller: opts.caller === "oracle" ? "oracle" : "cutter", busy: () => false, budget: budgetOf(1), dbPath },
      turnId: `eval_${Date.now().toString(36)}`,
      maxCalls: 3,
      inject: { run: "eval", facts: [], film: FILM, instruction: c.u },
    });
    const call = out.calls.find((x) => x.tool === "propose_edit" && x.ok);
    const ops = ((call?.args ?? {}) as { ops?: ClipOpInput[] }).ops ?? [];
    const after = call === undefined ? undefined : applyClipOps(FILM, ops);
    const stray = after === undefined ? [] : collateral(FILM, after, new Set(c.scope));
    const ok = stray.length === 0 && c.expect(after, out.question ?? "");
    if (ok) passed += 1;
    else {
      const refused = out.calls.filter((x) => !x.ok).at(-1);
      failures.push({
        case: c.u, kind: classify(out, call !== undefined, stray),
        ...(stray.length > 0 ? { detail: `also changed ${stray.join(", ")}` }
          : refused === undefined ? {} : { detail: `${refused.code ?? "refused"}: ${refused.detail ?? ""}` }),
      });
    }
    const what = out.kind === "ask" ? `ASK "${(out.question ?? "").slice(0, 40)}…"` : `${out.kind} ${ops.length} ops`;
    opts.log?.(`${ok ? "ok  " : "FAIL"} ${String(Date.now() - started).padStart(6)}ms  ${what.padEnd(34)} ${c.u}`);
    // Said as it happens, like the editor's: a wrong op is only fixed by reading it.
    if (!ok) for (const x of out.calls) opts.log?.(`       ${x.ok ? "staged" : "refused"} ${JSON.stringify((x.args as { ops?: unknown }).ops)} ${x.detail ?? ""}`);
  }
  return { passed, total: cases.length, failures };
}
