/**
 * Enough of JSON Schema to constrain a model's output, and no more. `Record<string,
 * unknown>` would have been a name with no safety behind it — it accepts `{foo: 1}`.
 * This at least requires a `type`, and makes a misspelled `propertys` an error.
 */
export type JsonSchema =
  | { type: "string" | "number" | "integer" | "boolean"; description?: string }
  | { type: "array"; items: JsonSchema; description?: string }
  | {
      type: "object";
      properties: Readonly<Record<string, JsonSchema>>;
      required?: ReadonlyArray<string>;
      description?: string;
    };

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
}

export async function chat(opts: ChatOptions): Promise<string> {
  const started = Date.now();
  const body: Record<string, unknown> = {
    model: opts.model,
    stream: false,
    messages: [
      ...(opts.system === undefined ? [] : [{ role: "system", content: opts.system }]),
      { role: "user", content: opts.prompt },
    ],
    options: { temperature: opts.temperature ?? 0.8 },
  };
  if (opts.schema !== undefined) body["format"] = opts.schema;

  const res = await fetch(`${host()}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(opts.signal === undefined ? {} : { signal: opts.signal }),
  });
  if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 300)}`);

  const json = (await res.json()) as { message?: { content?: string } };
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
