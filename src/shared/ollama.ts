import type { JsonSchema } from "@core/json-schema.ts";
export type { JsonSchema };


/**
 * Minimal Ollama client. Ollama is a daemon we do not own (ADR 0006): it has its own
 * residency policy, so anything that loads a model must also be able to release it.
 */
/** Read per call, not at import: a module-load constant cannot be overridden by a
 *  caller or a test, and silently ignores an env var set after startup. */
const host = (): string => process.env["OLLAMA_HOST"] ?? "http://127.0.0.1:11434";

export interface ChatOptions {
  readonly model: string;
  readonly prompt: string;
  readonly system?: string;
  readonly temperature?: number;
  /** A JSON schema turns free text into a parseable answer. */
  readonly schema?: JsonSchema;
  readonly signal?: AbortSignal;
  /** Called with the completed exchange, so the caller can record it. */
  readonly onCall?: (call: {
    purpose: string; model: string; system?: string;
    prompt: string; response: string; durationMs: number;
  }) => void;
  /** Which step of the caller's loop this is; recorded for debugging. */
  readonly purpose?: string;
  /** Override how long the model stays resident after this call. */
  readonly keepAlive?: string;
  /**
   * Override the context window for this call. Only for a prompt measured to need it: KV cache is
   * charged against the Governor's budget, and the provider's `ramGB` does not know you did.
   */
  readonly numCtx?: number;
  /** The most tokens the answer may take; `NUM_PREDICT` unless a long answer is expected. */
  readonly numPredict?: number;
  /** Set by `tuned`; absent leaves the daemon's defaults. */
  readonly sampling?: typeof QWEN_SAMPLING;
}

/** qwen2.5's own generation_config.json. Ollama's defaults are 0.9, 40 and no penalty. */
const QWEN_SAMPLING = { top_p: 0.8, top_k: 20, repeat_penalty: 1.05 } as const;

/**
 * A pipeline call asked the way qwen's makers and Ollama recommend: qwen's sampling, and a
 * structured answer near-greedy with its schema in the prompt as well as in `format`.
 *
 * The editor, cutter, locator and caster are NOT tuned: their evals were measured on the
 * daemon's defaults, and moving them is its own measured change.
 */
export const tuned = (opts: ChatOptions): ChatOptions => ({
  ...opts, sampling: QWEN_SAMPLING,
  ...(opts.schema === undefined ? {} : {
    temperature: Math.min(opts.temperature ?? 0, 0.3),
    prompt: `${opts.prompt}\n\nAnswer with JSON that matches this schema:\n${JSON.stringify(opts.schema)}`,
  }),
});

/** A runaway answer ends here instead of holding the stage: about 3000 English words. */
export const NUM_PREDICT = 4096;

/**
 * How long Ollama keeps a model resident after a request.
 *
 * Stated on EVERY call: the Governor's evict runs in a finally block, which a killed process
 * never reaches. An evening of interrupted renders left 9.5 GB resident with nothing running.
 * Two minutes: consecutive calls inside one stage do not reload several GB, and an abandoned
 * model is gone soon.
 */
export const KEEP_ALIVE = "2m";

/**
 * The context window, stated on every call rather than left to the daemon.
 *
 * Measured 2026-12-11 on qwen2.5:7b-instruct through Ollama 0.40.17: with no `num_ctx`,
 * a ~2.9k-token prompt arrived whole and a ~5k one did not — the daemon dropped the
 * FRONT and the model answered from the middle, with no error and no log line. Since
 * every instruction we write sits at the top of the prompt, the first thing a long
 * prompt lost was the rules it is judged by.
 *
 * Not 32768: at roughly 56 KB of KV cache a token that adds ~1.8 GB to the 4.8 GB the provider
 * declares to the Governor. 16k costs ~0.9 GB and clears every prompt sent today by a wide margin.
 */
export const NUM_CTX = 16_384;

export async function chat(opts: ChatOptions): Promise<string> {
  const started = Date.now();
  const body: Record<string, unknown> = {
    model: opts.model,
    stream: false,
    messages: [
      ...(opts.system === undefined ? [] : [{ role: "system", content: opts.system }]),
      { role: "user", content: opts.prompt },
    ],
    options: { temperature: opts.temperature ?? 0.8, num_ctx: opts.numCtx ?? NUM_CTX, num_predict: opts.numPredict ?? NUM_PREDICT, ...opts.sampling },
    keep_alive: opts.keepAlive ?? KEEP_ALIVE,
  };
  if (opts.schema !== undefined) body["format"] = opts.schema;

  const res = await fetch(`${host()}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(opts.signal === undefined ? {} : { signal: opts.signal }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);

  const json = (await res.json()) as { message?: { content?: string }; done_reason?: string };
  if (json.done_reason === "length") throw new Error(`ollama stopped at num_predict: the answer ran past ${opts.numPredict ?? NUM_PREDICT} tokens`);
  const content = json.message?.content;
  if (content === undefined || content.trim() === "") throw new Error("ollama returned no content");

  opts.onCall?.({
    purpose: opts.purpose ?? "chat", model: opts.model,
    ...(opts.system === undefined ? {} : { system: opts.system }),
    prompt: opts.prompt, response: content, durationMs: Date.now() - started,
  });
  return content;
}

/** Models Ollama currently holds in memory. The Governor's view of a daemon it does not own. */
export async function resident(): Promise<Array<{ name: string; sizeGB: number }>> {
  const res = await fetch(`${host()}/api/ps`);
  if (!res.ok) return [];
  const json = (await res.json()) as { models?: Array<{ name: string; size: number }> };
  return (json.models ?? []).map((m) => ({ name: m.name, sizeGB: m.size / 1e9 }));
}

/**
 * Ask Ollama to drop a model NOW. ADR 0006: if qwen stays resident while FLUX loads,
 * peak is ~11 GB on a 16 GB machine — measured at 4.8 + 6.03 — so this is the whole
 * reason the provider implements unload() at all.
 */
export async function evict(model: string): Promise<void> {
  await fetch(`${host()}/api/generate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, keep_alive: 0 }),
  }).catch(() => undefined);
}

export async function isUp(): Promise<boolean> {
  try {
    return (await fetch(`${host()}/api/version`)).ok;
  } catch {
    return false;
  }
}

/** Whether a model was pulled: a daemon that is up may still not have it. */
export async function hasModel(model: string): Promise<boolean> {
  try {
    const json = (await (await fetch(`${host()}/api/tags`)).json()) as { models?: Array<{ name: string }> };
    return (json.models ?? []).some((m) => m.name === model);
  } catch {
    return false;
  }
}

/**
 * Embed text with Ollama. Used to match a beat's shot description against supplied
 * image descriptions — the primary tier in the retrieval literature, where filename
 * matching is only the lexical fallback.
 */
export async function embed(
  model: string,
  input: ReadonlyArray<string>,
  signal?: AbortSignal,
): Promise<number[][]> {
  const res = await fetch(`${host()}/api/embed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, input, keep_alive: KEEP_ALIVE }),
    ...(signal === undefined ? {} : { signal }),
  });
  if (!res.ok) throw new Error(`ollama embed ${res.status}: ${(await res.text()).slice(0, 200)}`);

  const json = (await res.json()) as { embeddings?: number[][] };
  const out = json.embeddings;
  if (out === undefined || out.length !== input.length) {
    throw new Error(`ollama embed returned ${out?.length ?? 0} vectors for ${input.length} inputs`);
  }
  return out;
}

/** Cosine similarity. Ollama returns unnormalised vectors, so divide by the norms. */
export function cosine(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}
