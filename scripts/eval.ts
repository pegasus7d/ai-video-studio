/**
 * `bun run eval <corpus> [flags]` — measure a corpus and record the number, with its
 * spread, against the pack and the corpus it is about (plan 07 §3).
 *
 *   --caller oracle     play the hand-written answers through the same tools; must be 100 %
 *   --model <id>        override the pack's model (E4)
 *   --repeat <n>        runs; a sampled corpus defaults to 3, an exact one to 1
 *   --give tool|target|no-examples   one ablation at a time (E9.3); clip-edit also one-pack
 *   --with repair,look,bounce,why    loop v2's arms (plan 07 §4.5) and S10's why, each its own row
 *   --accept [--force "<reason>"]    make this the corpus's baseline; only ratchets (E5)
 *   --change "<what>"   the change column of the printed experiments row
 */
import { parseArgs } from "node:util";
import { loadPack } from "@core/agent-pack.ts";
import { ARMS, type Arm, type Give } from "@scripts/eval-editor.ts";
import { findCorpus } from "@scripts/eval-corpora.ts";
import type { CutterGive } from "@scripts/eval-cutter.ts";
import {
  accept, corpusHash, fault, readBaseline, row, summarise, writeBaseline, writeResult,
  type FailureKind,
} from "@scripts/eval-record.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    caller: { type: "string", default: "model" },
    model: { type: "string" },
    repeat: { type: "string" },
    give: { type: "string" },
    with: { type: "string" },
    accept: { type: "boolean", default: false },
    force: { type: "string" },
    change: { type: "string" },
  },
});

const corpus = findCorpus(positionals[0] ?? "");
const caller = values.caller as "model" | "oracle";
const give = values.give as Give | CutterGive | undefined;
const arms = (values.with ?? "").split(",").filter((a) => a !== "") as Arm[];
if (corpus === undefined || !["model", "oracle"].includes(caller)
  || (give !== undefined && !["tool", "target", "no-examples", "one-pack"].includes(give))
  || (give === "one-pack" && corpus?.id !== "clip-edit")
  || arms.some((a) => !ARMS.includes(a))) {
  process.stderr.write("usage: bun run eval <corpus> [--caller oracle] [--model id] [--repeat n] " +
    "[--give tool|target|no-examples|one-pack] [--with repair,look,bounce,why] [--accept [--force reason]] [--change text]\n");
  process.exit(2);
}

const pack = loadPack("agents", corpus.agent);
const model = values.model ?? pack.model.id;
const repeat = Number(values.repeat ?? (corpus.kind === "sampled" && caller === "model" ? 3 : 1));
// Local, not UTC: a run at 03:00 IST belongs to the date the person sees.
const today = new Date().toLocaleDateString("sv");
const log = (line: string): void => { process.stdout.write(`${line}\n`); };

const started = Date.now();
const scores: number[] = [];
const kinds = new Map<FailureKind, number>();
let total = 0;
for (let i = 1; i <= repeat; i += 1) {
  log(`\n— ${corpus.id} run ${i}/${repeat} · ${caller === "oracle" ? "oracle" : model}${give ? ` · give ${give}` : ""}${arms.length ? ` · with ${arms.join(",")}` : ""}`);
  const score = await corpus.run({
    caller, log, ...(values.model ? { model } : {}), ...(give ? { give } : {}), ...(arms.length ? { with: arms } : {}),
  });
  scores.push(score.passed);
  total = score.total;
  for (const f of score.failures) kinds.set(f.kind, (kinds.get(f.kind) ?? 0) + 1);
  log(`passed ${score.passed}/${score.total}`);

  if (fault(caller, score) === "corpus") {
    // E9.1: never read a model number against a corpus the oracle cannot pass.
    for (const f of score.failures) log(`CORPUS BUG  ${f.case}: ${f.kind} ${f.detail ?? ""}`);
    process.exit(1);
  }
}
const wallMs = Date.now() - started;
const spread = summarise(scores);
log(`\n${corpus.id}: min ${spread.min} · median ${spread.median} · max ${spread.max} of ${total} over ${spread.runs} runs`);
if (kinds.size > 0) log(`failures: ${[...kinds].map(([k, n]) => `${k} ${n}`).join(" · ")}`);

if (caller === "oracle") process.exit(0);
if (total === 0) {
  // Honest rather than convenient: a number over nothing would make the gate pass and mean nothing.
  process.stderr.write(`${corpus.id}: nothing to measure — not recorded\n`);
  process.exit(2);
}

// Only the plain measurement describes the pack; an ablation or an arm is a different question.
if (give === undefined && arms.length === 0 && corpus.latest !== false) {
  writeResult("agents", corpus.agent, {
    packHash: pack.hash, score: `${spread.median}/${total} (${Math.round(100 * spread.median / Math.max(1, total))}%)`,
    ran: today, note: corpus.note, passed: spread.median, total, ...spread, model, wallMs,
    remaining: corpus.remaining,
  });
}

const before = readBaseline(corpus.id);
log(`\n${row({
  date: today, corpus: corpus.id, model, change: values.change ?? (give !== undefined ? `--give ${give}` : arms.length ? `--with ${arms.join(",")}` : "—"),
  ...(before === undefined ? {} : { before }), after: spread, remaining: corpus.remaining,
})}`);

if (values.accept) {
  if (corpus.files === undefined || give !== undefined || arms.length > 0) {
    process.stderr.write("only a plain run of a corpus with files can be accepted\n");
    process.exit(2);
  }
  try {
    writeBaseline(corpus.id, accept(before, {
      ...spread, corpusHash: corpusHash(corpus.files), model, ran: today,
    }, values.force));
  } catch (err) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
  log(`accepted as evals/${corpus.id}/baseline.json`);
}
