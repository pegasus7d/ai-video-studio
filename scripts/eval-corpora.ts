/**
 * Every corpus `bun run eval` knows, as rows (plan 07 E1). Adding a capability is
 * adding a row here — not a third branch in `eval.ts`.
 */
import { runEdit, type Give } from "@scripts/eval-editor.ts";
import type { EvalScore } from "@scripts/eval-record.ts";
import { CORPUS_FILES } from "../evals/edit/cases.ts";
import { runCutter, type CutterGive } from "@scripts/eval-cutter.ts";
import { CORPUS_FILES as CLIP_FILES } from "../evals/clip-edit/cases.ts";

export interface RunOptions {
  readonly caller: "model" | "oracle";
  readonly model?: string;
  readonly give?: Give | CutterGive;
  readonly log: (line: string) => void;
}

export interface Corpus {
  readonly id: string;
  /** The pack whose `agents/<id>/eval/latest.json` this corpus keeps fresh. */
  readonly agent: string;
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
    run: ({ caller, model, give, log }) => runEdit({
      caller, log, ...(model === undefined ? {} : { model }), ...(give === undefined || give === "one-pack" ? {} : { give }),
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
  packs("narrator"),
  packs("shot-designer"),
];

/** By corpus id, or by the agent it measures — `bun run eval editor` still works. */
export const findCorpus = (name: string): Corpus | undefined =>
  CORPORA.find((c) => c.id === name) ?? CORPORA.find((c) => c.agent === name);
