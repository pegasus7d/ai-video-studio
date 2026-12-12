import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { IngestOut } from "@stages/ingest/schema.ts";
import { TranscribeIn, TranscribeOut } from "@stages/transcribe/schema.ts";

/**
 * One unit per ingested clip that has sound, numbered as its ingest unit so compose
 * pairs them by index. A silent clip has nothing to say and gets no unit.
 */
export default defineStage<"transcribe">({
  kind: "transcribe",
  // Stages reach each other through the manifest, never by import.
  upstream: ["ingest"],
  io: { in: TranscribeIn, out: TranscribeOut },

  async plan(upstream, ctx) {
    return upstream
      .filter((a) => a.stage === "ingest")
      .flatMap((a) => {
        const o = outOf(a, IngestOut);
        const index = a.unitId.split("-").at(-1) ?? "";
        return o.hasAudio ? [unit(`transcribe-${index}`, { clipPath: o.clipPath, durationMs: o.durationMs }, ctx.seed)] : [];
      })
      .sort((a, b) => a.unitId.localeCompare(b.unitId));
  },
});
