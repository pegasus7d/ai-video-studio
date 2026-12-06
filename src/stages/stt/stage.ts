import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { SttIn, SttOut } from "@stages/stt/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";

/** Pairs each beat's text with the audio TTS produced for it, by matching unit index. */
export default defineStage<"stt">({
  kind: "stt",
  upstream: ["beats", "tts"],
  io: { in: SttIn, out: SttOut },
  async plan(upstream, ctx) {
    const beatsArtifact = upstream.find((a) => a.stage === "beats");
    if (beatsArtifact === undefined) throw new Error("stt.plan: no beats artifact upstream");
    const texts = new Map(outOf(beatsArtifact, BeatsOut).beats.map((b) => [b.index, b.text]));

    return upstream
      .filter((a) => a.stage === "tts")
      .map((a) => {
        const index = indexOf(a.unitId);
        const text = texts.get(index);
        if (text === undefined) throw new Error(`stt.plan: no beat text for tts unit ${a.unitId}`);
        const tts = outOf(a, TtsOut);
        return unit(`stt-${String(index).padStart(4, "0")}`, {
          audioPath: tts.audioPath, text, durationMs: tts.durationMs,
        }, ctx.seed + index);
      })
      .sort((a, b) => a.unitId.localeCompare(b.unitId));
  },
});

function indexOf(unitId: string): number {
  const n = Number(unitId.split("-").at(-1));
  if (!Number.isInteger(n)) throw new Error(`stt.plan: cannot read an index from ${unitId}`);
  return n;
}
