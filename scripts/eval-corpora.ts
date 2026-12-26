/**
 * Every corpus `bun run eval` knows, as rows (plan 07 E1). Adding a capability is
 * adding a row here — not a third branch in `eval.ts`.
 */
import { runEdit, type Arm, type Give } from "@scripts/eval-editor.ts";
import type { EvalScore } from "@scripts/eval-record.ts";
import { runLocate } from "@scripts/eval-demo.ts";
import { CORPUS_FILES } from "../evals/edit/cases.ts";
import { runCutter, type CutterGive } from "@scripts/eval-cutter.ts";
import { CORPUS_FILES as CLIP_FILES } from "../evals/clip-edit/cases.ts";
import { CORPUS_FILES as ORCHESTRATE_FILES } from "../evals/orchestrate/cases.ts";
import { runJudge } from "@scripts/eval-judge.ts";
import { runOrchestrate } from "@scripts/eval-orchestrate.ts";
import { runCast } from "@scripts/eval-cast.ts";
import { runStream } from "@scripts/eval-stream.ts";

export interface RunOptions {
  readonly caller: "model" | "oracle";
  readonly model?: string;
  readonly give?: Give | CutterGive;
  readonly with?: ReadonlyArray<Arm>;
  readonly log: (line: string) => void;
}

export interface Corpus {
  readonly id: string;
  /** The pack whose `agents/<id>/eval/latest.json` this corpus keeps fresh. */
  readonly agent: string;
  /** False when this corpus is not the measure `agents/<agent>/eval/latest.json` keeps. */
  readonly latest?: false;
  readonly capability: string;
  /** `sampled` needs a model and repeats (default 3); `exact` runs once. */
  readonly kind: "exact" | "sampled";
  /** The files a baseline is about; absent means no `--accept`. */
  readonly files?: ReadonlyArray<string>;
  /** What this number does not establish (E2). */
  readonly remaining: ReadonlyArray<string>;
  readonly note: string;
  readonly run: (opts: RunOptions) => Promise<EvalScore>;
}

/** The stage packs are measured over every recorded call, by `eval-packs.ts`. */
const packs = (id: string): Corpus => ({
  id, agent: id, capability: "pack obedience", kind: "exact",
  remaining: ["not a judgement of prose"],
  note: "its own pack's prohibitions, over every recorded call; not a judgement of prose",
  run: async ({ log }) => {
    const proc = Bun.spawn(["bun", "run", "scripts/eval-packs.ts"], { stdout: "pipe", stderr: "inherit" });
    const out = await new Response(proc.stdout).text();
    await proc.exited;
    log(out.trimEnd());
    const m = new RegExp(`^${id}: (\\d+)/(\\d+) clean`, "mu").exec(out);
    return m === null
      ? { passed: 0, total: 0, failures: [] }
      : { passed: Number(m[1]), total: Number(m[2]), failures: [] };
  },
});

export const CORPORA: ReadonlyArray<Corpus> = [
  {
    id: "edit", agent: "editor", capability: "shot edits", kind: "sampled",
    files: CORPUS_FILES,
    remaining: [
      "one 14-shot film", "20 utterances", "oracle answers converted from the 2026-12-11 host run, not yet re-read by a person",
    ],
    note: "the frozen 20-utterance corpus, through the shipping loop",
    run: ({ caller, model, give, log, with: arms }) => runEdit({
      caller, log, ...(model === undefined ? {} : { model }), ...(give === undefined || give === "one-pack" ? {} : { give }),
      ...(arms === undefined ? {} : { with: arms }),
    }),
  },
  {
    id: "clip-edit", agent: "cutter", capability: "editing across videos", kind: "sampled",
    files: CLIP_FILES,
    remaining: [
      "one three-clip film, hand-written transcripts (no Whisper in the loop)", "30 instructions, written by the builder",
      "no match_loudness op", "scored on the Timeline, not on a render",
    ],
    note: "30 clip instructions over three clips, through the shipping loop and the preserve-set gate",
    run: ({ caller, model, give, log }) => runCutter({
      caller, log, ...(model === undefined ? {} : { model }), ...(give === undefined ? {} : { give }),
    }),
  },
  {
    id: "locate", agent: "locator", capability: "point at a named target on a screenshot", kind: "sampled",
    files: ["evals/demo/cases.json", "evals/demo/oracle.json"],
    remaining: [
      "five fixture apps drawn by us, not real products", "25 text targets and 5 icons, first screens only",
      "OCR settings were chosen on this same corpus", "the point is a word's centre, not the control's",
    ],
    note: "OCR words as a closed list; the 7B picks one id or asks (plan 07 S8)",
    run: ({ caller, model, log }) => runLocate({ caller, log, ...(model === undefined ? {} : { model }) }),
  },
  {
    id: "orchestrate", agent: "editor", latest: false, capability: "the director loop", kind: "sampled",
    files: ORCHESTRATE_FILES,
    remaining: [
      "one 14-shot film", "shot edits only — clip tasks wait for S7's clip verbs", "the measure is the timeline check, not pixels",
    ],
    note: "15 tasks judged on the film as staged + 5 opposed bias probes",
    run: async ({ caller, model, log, with: arms }) => {
      const s = await runOrchestrate({ caller, log, ...(model === undefined ? {} : { model }), ...(arms === undefined ? {} : { with: arms }) });
      log(`offered a change no check measured: ${s.claims}`);
      return s;
    },
  },
  {
    id: "stream", agent: "editor", latest: false, capability: "the chat's live view of a turn", kind: "sampled",
    remaining: [
      "six edit turns on one film, in-process — no browser, no network between server and page",
      "the editor's two tools; no turn here starts a render, so the embedded run card is a test, not a row",
    ],
    note: "six edit turns watched over the SSE route, then replayed from rows (plan 07 S10)",
    run: async ({ caller, model, log }) => runStream({ caller, log, ...(model === undefined ? {} : { model }) }),
  },
  {
    id: "cast", agent: "caster", capability: "casting 3D animals and the empty place behind them", kind: "sampled",
    files: ["evals/cast/cases.json"],
    remaining: ["25 shots over five films, pictures frozen", "judges who is cast and the words of the place, not taste in camera or travel", "says nothing about what FLUX then draws"],
    note: "25 shots, one film in Hindi: the right animal or none, and a picture prompt that names nobody (ADR 0033)",
    run: ({ caller, model, log }) => runCast({ caller, log, ...(model === undefined ? {} : { model }) }),
  },
  {
    id: "judge", agent: "picture-judge", capability: "is this still wrong, and how", kind: "exact",
    files: ["evals/judge/cases.json"],
    remaining: [
      "stills from nine films, labelled by the builder", "two of the four sameSubject cases are pictures swapped in from another film",
      "borderline pictures were left out", "duplicates are the same picture held, not two alike ones",
    ],
    note: "labelled stills from past runs: every problem found and no other (ADR 0036)",
    run: ({ caller, model, log }) => runJudge({ caller, log, ...(model === undefined ? {} : { model }) }),
  },
  packs("narrator"),
  packs("shot-designer"),
];

/** By corpus id, or by the agent it measures — `bun run eval editor` still works. */
export const findCorpus = (name: string): Corpus | undefined =>
  CORPORA.find((c) => c.id === name) ?? CORPORA.find((c) => c.agent === name);
