import { hashJson } from "@core/hash.ts";
import type { RunContext } from "@core/run-context.ts";
import { animalStory } from "@shared/image-prompt-check.ts";

/** The picture judge by id, as `judgeStills` calls it; undefined, and said once, when it cannot run. */
export async function judgeFor(id: string, ctx: RunContext) {
  if (id === "") return undefined;
  const provider = ctx.providersFor("judge").find((p) => p.meta.id === id);
  const ready = provider === undefined ? { ok: false as const, reason: "not a registered judge provider" } : await provider.isAvailable();
  if (provider === undefined || !ready.ok) {
    ctx.report("-", `nothing is judged: ${id}: ${ready.ok ? "" : ready.reason}`);
    return undefined;
  }
  const params = provider.params.parse(ctx.paramsFor(id));
  const film = { topic: ctx.request.topic, noPeople: animalStory(ctx.request.topic) };
  return {
    release: async () => { await provider.unload?.(); },
    judge: async (unitId: string, q: { path: string; prompt: string; plate?: true; at?: "first" | "last"; reference?: string; previous?: string }) => {
      const input = { at: "still" as const, ...q, ...film };
      for await (const r of provider.run([{ unitId, input, inputHash: hashJson(input), seed: 0 }], params, ctx)) {
        if (r.ok) return r.out;
        throw new Error(r.error);
      }
      throw new Error("no verdict");
    },
  };
}
