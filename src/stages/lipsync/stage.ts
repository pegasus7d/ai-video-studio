import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { LipsyncIn, LipsyncOut } from "@stages/lipsync/schema.ts";
import { SttOut } from "@stages/stt/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";

const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));

/**
 * A mouth for each beat's narration (plan 07 §4.3). Routed only by a profile that
 * makes character films; unrouted, the stage is skipped and compose draws no one.
 */
export default defineStage<"lipsync">({
  kind: "lipsync",
  // Stages reach each other through the manifest, never by import.
  upstream: ["tts", "stt"],
  io: { in: LipsyncIn, out: LipsyncOut },

  async plan(upstream, ctx) {
    const words = new Map(upstream.filter((a) => a.stage === "stt")
      .map((a) => [indexOf(a.unitId), outOf(a, SttOut).words.map(({ startMs, endMs }) => ({ startMs, endMs }))]));
    return upstream
      .filter((a) => a.stage === "tts")
      .map((a) => {
        const index = indexOf(a.unitId);
        const timed = words.get(index);
        return unit(`lipsync-${String(index).padStart(4, "0")}`, {
          audioPath: outOf(a, TtsOut).audioPath, fps: ctx.request.canvas.fps,
          ...(timed === undefined ? {} : { words: timed }),
        }, ctx.seed + index);
      })
      .sort((a, b) => a.unitId.localeCompare(b.unitId));
  },
});
