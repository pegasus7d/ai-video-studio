import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { TtsIn, TtsOut } from "@stages/tts/schema.ts";

/** Fans out: one unit per beat. The batch is what the provider receives (ADR 0004). */
export default defineStage<"tts">({
  kind: "tts",
  upstream: ["beats"],
  io: { in: TtsIn, out: TtsOut },
  async plan(upstream, ctx) {
    const artifact = upstream.find((a) => a.stage === "beats");
    if (artifact === undefined) throw new Error("tts.plan: no beats artifact upstream");
    return outOf(artifact, BeatsOut).beats.map((beat) =>
      unit(`tts-${String(beat.index).padStart(4, "0")}`, { text: beat.text }, ctx.seed + beat.index));
  },
});
