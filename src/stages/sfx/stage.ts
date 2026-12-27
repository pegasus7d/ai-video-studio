import { defineStage, unit } from "@core/stage.ts";
import { cuesOf } from "@shared/sounds.ts";
import { SfxIn, SfxOut } from "@stages/sfx/schema.ts";

/**
 * The sounds of a film (ADR 0055): one unit a sound, however many shots it is heard in. `beats` is upstream so that a
 * film of clips, which has no shots to name, asks for none.
 */
export default defineStage<"sfx">({
  kind: "sfx",
  upstream: ["beats"],
  optional: ["beats"],
  io: { in: SfxIn, out: SfxOut },

  async plan(upstream, ctx) {
    if (!upstream.some((a) => a.stage === "beats")) return [];
    const asks = new Map(cuesOf(ctx.request.fixtureDir).map((c) => [c.key, c.ask]));
    return [...asks].map(([key, ask]) => unit(key, ask, ctx.seed));
  },
});
