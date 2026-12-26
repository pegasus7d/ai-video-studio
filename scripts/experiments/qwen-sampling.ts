import { mkdirSync, rmSync } from "node:fs";
import script from "@providers/script/ollama-qwen.ts";
import beats from "@providers/beats/ollama-qwen-beats.ts";
import { createDb } from "@core/db/client.ts";
import { putLlmCall } from "@core/llm-log.ts";
import { similarity } from "@shared/film-check/repeats.ts";

/**
 * Script and beats through the real providers: 5 topics, 3 takes each, every call written
 * to a FRESH ./artifacts/manifest.db so `bun run eval shot-designer` and `eval narrator`
 * score exactly these calls. Run it from the checkout being measured.
 *
 *   bun scripts/experiments/qwen-sampling.ts
 *
 * The critique-and-revise pass is off: it doubles the time and is the same sampler again.
 * Prints, per take: beats asked again, beats left without a description, and the highest
 * similarity between two sentences of one script (a fact told twice).
 */
const TOPICS = ["why the sky is blue", "how Roman aqueducts carried water", "how volcanoes erupt",
  "the last climb of Mallory and Irvine", "how a colony of ants moves a boulder"];
const TAKES = 3;

mkdirSync("artifacts", { recursive: true });
for (const f of ["", "-wal", "-shm"]) rmSync(`artifacts/manifest.db${f}`, { force: true });
const db = createDb("artifacts/manifest.db");
let seq = 0;
const started = Date.now();
const total = { lines: 0, repaired: 0, fallback: 0, failed: 0, overlap: [] as number[] };

for (const [t, topic] of TOPICS.entries()) for (let take = 0; take < TAKES; take++) {
  const ctxFor = (stage: string, providerId: string) => ({
    signal: new AbortController().signal, request: { topic, language: "en" },
    report: (_u: string, m: string) => { if (/asked again/u.test(m)) total.repaired += 1; },
    recordLlm: (call: object) => putLlmCall(db, { id: `c${seq}`, runId: `r${t}-${take}`, stage, providerId, seq: seq++, createdAt: new Date(), ...call } as never),
  });
  const run = async (p: typeof script | typeof beats, stage: string, input: object) => {
    for await (const r of p.run([{ unitId: `${stage}-0`, seed: take, inputHash: "x", input }] as never, p.params.parse(stage === "script" ? { revise: false } : {}) as never, ctxFor(stage, p.meta.id) as never)) {
      if (r.ok) return r.out as never;
      console.log(`  ${stage} FAILED: ${r.error}`);
    }
    total.failed += 1;
    return undefined;
  };
  const s = await run(script, "script", { topic, sources: "", targetMinutes: 1 }) as { body: string } | undefined;
  if (s === undefined) continue;
  const said = s.body.split(/(?<=[.!?])\s+/u).filter((x) => x.trim() !== "");
  const worst = Math.max(0, ...said.flatMap((a, i) => said.slice(i + 1).map((b) => similarity(a, b))));
  total.overlap.push(worst);
  const b = await run(beats, "beats", { body: s.body }) as { beats: Array<{ fallback?: true }> } | undefined;
  total.lines += b?.beats.length ?? 0;
  total.fallback += b?.beats.filter((x) => x.fallback).length ?? 0;
  console.log(`${topic} #${take}: ${said.length} sentences, worst overlap ${worst.toFixed(2)}, so far ${total.repaired} asked again`);
}
await script.unload?.();
const mean = total.overlap.reduce((a, b) => a + b, 0) / Math.max(1, total.overlap.length);
console.log(JSON.stringify({ lines: total.lines, repaired: total.repaired, fallback: total.fallback, failed: total.failed,
  overlapMean: Number(mean.toFixed(3)), overlapMax: Math.max(...total.overlap), wallS: Math.round((Date.now() - started) / 1000) }));
if (total.failed > 0) process.exit(1);
