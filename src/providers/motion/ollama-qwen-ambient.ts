import { z } from "zod";
import { loadPack } from "@core/agent-pack.ts";
import { compose } from "@core/prompt.ts";
import { defineProvider } from "@core/provider.ts";
import { chat, evict, isUp, tuned, type JsonSchema } from "@shared/ollama.ts";
import { MotionOut } from "@stages/motion/schema.ts";

/**
 * Whether a picture holds something that moves on its own (ADR 0030 addendum), asked of
 * qwen with the picture's description. The instruction is `agents/ambient/AGENT.md`. A
 * "no" costs the picture its clip (still + camera move) and saves ~8 min of sd.cpp.
 * ponytail: judged from the description, not the pixels; a vision model goes here with the vision-caption step.
 */
const AMBIENT = loadPack("agents", "ambient");
const SCHEMA: JsonSchema = {
  type: "object",
  properties: { moves: { type: "boolean" }, what: { type: "string" } },
  required: ["moves", "what"],
};

let loaded: string | undefined;

export default defineProvider<"motion", { model: string }>({
  meta: {
    id: "ollama/qwen-ambient", stage: "motion", backend: "ollama",
    // The brain, the same model as the other ollama providers.
    ramGB: 11, heavy: true, costPerUnit: 0, quality: 0.6, version: "1.1.0",
  },
  params: z.strictObject({ model: z.string().default(AMBIENT.model.id) }),
  /** The pack's hash: editing agents/ambient/ must invalidate its answers. */
  identity: () => ({ pack: AMBIENT.hash }),
  isAvailable: async () => ((await isUp()) ? { ok: true } : { ok: false, reason: "ollama is not responding — start it with `ollama serve`" }),
  holds: (params) => params.model,
  async unload() {
    if (loaded !== undefined) await evict(loaded);
  },

  async *run(units, params, ctx) {
    loaded = params.model;
    for (const u of units) {
      try {
        const { system, user } = compose(AMBIENT.template, { run: {}, turn: { description: u.input.description } });
        const raw = await chat(tuned({
          model: params.model, temperature: AMBIENT.model.temperature ?? 0, signal: ctx.signal, schema: SCHEMA,
          purpose: "ambient", onCall: (call) => ctx.recordLlm({ unitId: u.unitId, ...call }), system, prompt: user,
        }));
        const said = JSON.parse(raw) as { moves?: unknown; what?: unknown };
        const what = typeof said.what === "string" ? said.what.trim() : "";
        const out = MotionOut.parse({ moves: said.moves === true, what: said.moves === true ? what : "" });
        ctx.report(u.unitId, out.moves ? `picture ${u.input.picture}: ${out.what || "something"} moves on its own — animating`
          : `picture ${u.input.picture}: nothing moves on its own — still + camera move`);
        yield { unitId: u.unitId, ok: true, paths: [], out };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});
