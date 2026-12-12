/**
 * Does `mlx/whisper-asr` keep "um" and "uh"? (plan 07 §4.4: "unverified"; S7.)
 *
 * `cut_words fillers` is only as good as a transcript that writes fillers down, and
 * Whisper is trained on transcripts that drop them. Kokoro (open, the repo's own TTS)
 * speaks ten sentences with known fillers; the stt sidecar transcribes each twice —
 * with no prompt, and with the provider's disfluent prompt — and this counts the
 * fillers that survive. Synthetic speech, so this is an upper bound on a phone clip.
 *
 *   bun run scripts/experiments/whisper-fillers.ts
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { streamJsonl } from "@core/sidecar.ts";
import provider from "@providers/transcribe/mlx-whisper-asr.ts";

const PYTHON = resolve("sidecars/.venv/bin/python");
const SENTENCES = [
  "So, um, this is the beach we went to last summer.",
  "Uh, I think the waves were bigger in the morning.",
  "We drove, um, about two hours to get here.",
  "And then, uh, the drone battery died.",
  "Um, okay, let me start again.",
  "This part is, uh, my favourite bit of the coast.",
  "Hmm, I am not sure, um, where the path goes.",
  "So we, uh, we waited for the sun to come out.",
  "It was cold, um, really cold.",
  "Uh, that is it for today, thanks for watching.",
];
const FILLER = /^(um+|uh+|hmm+|er+m?|ah+)\W*$/iu;
const spoken = SENTENCES.join(" ").split(/\s+/u).filter((w) => FILLER.test(w)).length;

const dir = mkdtempSync(join(tmpdir(), "whisper-fillers-"));
const jobs = SENTENCES.map((text, i) => ({ unitId: `s${i}`, text, outPath: join(dir, `s${i}.wav`) }));
for await (const e of streamJsonl(PYTHON, ["-I", resolve("sidecars/mlx_tts.py")], jobs, { onLog: () => {} })) {
  if (e.type === "fatal" || (e.type === "result" && !e.ok)) throw new Error(`tts: ${JSON.stringify(e)}`);
}

const prompt = provider.params.parse({}).prompt;
for (const [label, text] of [["no prompt", ""], ["disfluent prompt", prompt]] as const) {
  const asr = jobs.map((j) => ({ unitId: j.unitId, audioPath: j.outPath, text, language: "en" }));
  let kept = 0;
  let words = 0;
  for await (const e of streamJsonl(PYTHON, ["-I", resolve("sidecars/mlx_stt.py")], asr, { onLog: () => {} })) {
    if (e.type !== "result" || !e.ok) continue;
    const ws = (e["words"] as Array<{ word: string }>).map((w) => w.word);
    words += ws.length;
    kept += ws.filter((w) => FILLER.test(w)).length;
    console.log(`${label.padEnd(16)} ${e.unitId}: ${ws.join(" ")}`);
  }
  console.log(`${label}: ${kept}/${spoken} fillers kept · ${words} words`);
}
