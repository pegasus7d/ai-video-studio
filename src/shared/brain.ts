import { BRAIN_MODEL } from "@core/brain-model.ts";
export { BRAIN_MODEL };

/**
 * The brain on Colab (scripts/colab/brain.sh): one model, on a free T4 behind an SSH tunnel, that comes and
 * goes. It is used while it is there and never needed: every call may be answered by the Mac's own Ollama.
 */

/** Whether a name Ollama lists is this model: one pulled without a tag is listed as `model:latest`. */
export const sameModel = (listed: string, model: string): boolean => listed === model || listed === `${model}:latest`;

/** `AVS_BRAIN_URL` moves it; set to nothing, the brain stays on the Mac. */
const url = (): string => process.env["AVS_BRAIN_URL"] ?? "http://127.0.0.1:11435";
/** A round trip through the tunnel is well under a second. */
const PROBE_MS = 2000;
const FRESH_MS = 10_000;
let last: { base: string; up: boolean; at: number } | undefined;

/**
 * Where Colab answers for this model, if it does now. Asks whether the model is LOADED there, not whether
 * the port is open: a shot painted on the same GPU stops the brain while the tunnel stays up.
 */
export async function colabBrain(model: string): Promise<string | undefined> {
  const base = url();
  if (model !== BRAIN_MODEL || base === "") return undefined;
  if (last === undefined || last.base !== base || Date.now() - last.at > FRESH_MS) {
    const up = await fetch(`${base}/api/ps`, { signal: AbortSignal.timeout(PROBE_MS) })
      .then(async (r) => ((await r.json()) as { models?: Array<{ name: string }> }).models?.some((m) => sameModel(m.name, model)) ?? false)
      .catch(() => false);
    last = { base, up, at: Date.now() };
  }
  return last.up ? base : undefined;
}

/** A call failed there: the calls that follow go to the Mac until the next check. */
export const brainFailed = (base: string): void => { last = { base, up: false, at: Date.now() }; };
