import type { JsonSchema } from "@core/json-schema.ts";
import { type ChatOptions, KEEP_ALIVE } from "@shared/ollama.ts";

const host = (): string => process.env["OLLAMA_HOST"] ?? "http://127.0.0.1:11434";
/** An answer is ~70 tokens; past this it is not one. */
const NUM_PREDICT = 300;
/** Two pictures at 1024 px and the pack are ~3k tokens; the KV cache is real memory. */
const NUM_CTX = 8192;
/** A look takes ~10 s, a cold load ~20 more. One that hangs must not hold the stage. */
const TIMEOUT_MS = 120_000;

export interface LookOptions extends Pick<ChatOptions, "model" | "onCall" | "signal"> {
  readonly system: string; readonly prompt: string; readonly purpose: string; readonly schema: JsonSchema;
  /** Base64, in the order the prompt speaks of them. */
  readonly images: ReadonlyArray<string>;
}

/**
 * One question to a Qwen vision model about one or more pictures, answered in the schema.
 *
 * Raw, with the think block already closed. `qwen3-vl:8b` on Ollama is the THINKING build:
 * measured on 0.31.1 it ignores `think: false`, thinks past 5 minutes a picture and only
 * then looks at `format`. Handed a finished think block it answers in ~70 tokens.
 */
export async function look(o: LookOptions): Promise<string> {
  const started = Date.now();
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const prompt = `<|im_start|>system\n${o.system}<|im_end|>\n<|im_start|>user\n${o.images.map((_, i) => `[img-${i}]`).join("")}${o.prompt}<|im_end|>\n` +
    "<|im_start|>assistant\n<think>\n\n</think>\n\n";
  const res = await fetch(`${host()}/api/generate`, {
    method: "POST", headers: { "content-type": "application/json" },
    signal: o.signal === undefined ? timeout : AbortSignal.any([o.signal, timeout]),
    body: JSON.stringify({
      model: o.model, stream: false, raw: true, prompt, images: o.images, format: o.schema, keep_alive: KEEP_ALIVE,
      options: { temperature: 0, num_ctx: NUM_CTX, num_predict: NUM_PREDICT },
    }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { response?: string; done_reason?: string };
  if (json.done_reason === "length") throw new Error(`the answer ran past ${NUM_PREDICT} tokens`);
  const response = json.response ?? "";
  o.onCall?.({ purpose: o.purpose, model: o.model, system: o.system, prompt: o.prompt, response, durationMs: Date.now() - started });
  return response;
}
