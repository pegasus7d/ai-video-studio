import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { SceneBrief, sceneShots } from "@shared/episode-scene.ts";
import { storedRefs } from "@shared/series.ts";
import "@stages/beats/schema.ts";

/** One scene of an episode (ADR 0056): its shot table is the film's shots, one for one. No model writes anything. */
export default defineProvider<"beats", Record<never, never>>({
  meta: {
    id: "episode/scene", stage: "beats", backend: "fixture",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 1, version: "1.0.0",
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),
  async *run(units, _params, ctx) {
    for (const unit of units) {
      try {
        let raw: unknown;
        try { raw = JSON.parse(unit.input.body); } catch { throw new Error("the story is not a scene of an episode: `avs episode make <id> --scene <n>` writes one"); }
        const beats = await Promise.all(sceneShots(SceneBrief.parse(raw)).map(async ({ index, text, start, refs, ...shot }) => {
          const kept = await storedRefs(refs, ctx.artifactsDir);
          return { index, text, shot: { ...shot, refs: kept, start: kept[refs.indexOf(start)]! } };
        }));
        yield { unitId: unit.unitId, ok: true, paths: [], out: { beats } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  },
});
