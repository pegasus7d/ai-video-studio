import { host, KEEP_ALIVE } from "@shared/ollama.ts";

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
