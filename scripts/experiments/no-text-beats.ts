import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join } from "node:path";
import beats from "@providers/beats/ollama-qwen-beats.ts";
import { breaches } from "@core/pack-rules.ts";

/**
 * Does the shot designer still ASK pictures for text? (docs/experiments.md, "No fake text")
 *
 * The 'why the sky is blue' script (run_mxkait9n, read from the main checkout's manifest)
 * through the real beats provider, three times, counting image prompts that breach the
 * pack's own `no-screen-text` rule. The pack loads from `./agents` — run it from a folder
 * holding the old pack to measure before, from the repo to measure after.
 */
const db = new Database(join(homedir(), "Lab/ai-video-studio/artifacts/manifest.db"), { readonly: true });
const row = db.query(
  "select a.out from artifacts a join run_artifacts r on r.artifact_id = a.id where r.run_id = 'run_mxkait9n' and a.stage = 'script'",
).get() as { out: string };
const body = (JSON.parse(row.out) as { body: string }).body;
const params = beats.params.parse({ beats: 6, gestures: true });
const ctx = {
  report: () => {}, recordLlm: () => {}, signal: new AbortController().signal,
  request: { topic: "why the sky is blue" },
};

for (let run = 1; run <= 3; run++) {
  for await (const r of beats.run([{ unitId: "beats-0000", seed: 0, inputHash: "x", input: { body } }] as never, params, ctx as never)) {
    if (!r.ok) throw new Error(r.error);
    const prompts = (r.out as { beats: Array<{ imagePrompt?: string }> }).beats.map((b) => b.imagePrompt ?? "");
    const asks = prompts.flatMap((p) => breaches("shot-designer", p).filter((b) => b.rule === "no-screen-text").map((b) => b.found));
    console.log(`run ${run}: ${asks.length}/${prompts.length} prompts ask for text  ${asks.join(" | ")}`);
  }
}
await beats.unload?.();
