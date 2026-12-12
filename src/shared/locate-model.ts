import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import type { Pick } from "@shared/locate.ts";
import { chat } from "@shared/ollama.ts";

/**
 * `locate`'s model half: `agents/locator` through Ollama, its answer constrained to
 * an id from the list or "none". The model is the pack's unless the caller names one
 * (plan 07 E4: the eval's `--model`). Never throws: a daemon that is down is a
 * question, which `locate` turns into "where is it?".
 */
export function modelPick(opts: { model?: string; onCall?: Parameters<typeof chat>[0]["onCall"] } = {}): Pick {
  const pack = loadPack("agents", "locator");
  return async (target, list) => {
    const ids = [...list.matchAll(/^(\S+) "/gmu)].map((m) => m[1] as string);
    const { system, user } = compose(pack.template, { run: {}, turn: { target, words: list } });
    const text = await chat({
      model: opts.model ?? pack.model.id, system, prompt: user, temperature: pack.model.temperature,
      purpose: "locate",
      schema: {
        type: "object",
        properties: { id: { type: "string", enum: [...ids, "none"] }, ask: { type: "string" } },
        required: ["id"],
      },
      ...(opts.onCall === undefined ? {} : { onCall: opts.onCall }),
    });
    const answer = JSON.parse(text) as { id?: string; ask?: string };
    return { id: answer.id === "none" ? undefined : answer.id, ask: answer.ask };
  };
}
