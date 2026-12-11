/**
 * Does our chat() silently lose the front of a long prompt?
 *
 * A sentinel word sits at the very top of the prompt; the instruction to repeat it
 * sits at the bottom. If the daemon truncates to a window smaller than the prompt,
 * the oldest tokens go first and the sentinel is gone. The model is not being
 * tested on difficulty here: a model that can see the word always wins.
 */
const host = "http://127.0.0.1:11434";
const SENTINEL = "ZARQUON-7731";

const filler = (words: number): string => {
  const line = "The lighthouse keeper recorded the weather each morning without fail.";
  const out: string[] = [];
  for (let i = 0; i < Math.ceil(words / 11); i += 1) out.push(`${i}. ${line}`);
  return out.join("\n");
};

async function probe(words: number, numCtx?: number): Promise<string> {
  const prompt = [
    `The passphrase is ${SENTINEL}. Remember it.`,
    filler(words),
    "What was the passphrase stated at the very top? Answer with the passphrase only.",
  ].join("\n\n");

  const body: Record<string, unknown> = {
    model: "qwen2.5:7b-instruct",
    messages: [{ role: "user", content: prompt }],
    stream: false,
    keep_alive: "5m",
    options: { temperature: 0, ...(numCtx === undefined ? {} : { num_ctx: numCtx }) },
  };
  const res = await fetch(`${host}/api/chat`, { method: "POST", body: JSON.stringify(body) });
  const json = (await res.json()) as { message?: { content?: string }; prompt_eval_count?: number };
  const said = (json.message?.content ?? "").trim();
  return `${said.includes(SENTINEL) ? "SEES IT " : "LOST IT "} ${String(json.prompt_eval_count ?? "?").padStart(6)} tokens in · said: ${said.slice(0, 40)}`;
}

for (const words of [100, 1000, 2000, 4000, 8000]) {
  console.log(`default num_ctx · ~${words} words → ${await probe(words)}`);
}
console.log(`num_ctx 32768 · ~8000 words → ${await probe(8000, 32768)}`);
