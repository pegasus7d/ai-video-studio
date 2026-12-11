import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { Timeline } from "@core/timeline.ts";
import { requirements, upgrade } from "@core/timeline-upgrade.ts";
import "@stages/render/schema.ts";

/**
 * Renders nothing. Its job is to assert that the pipeline delivered a VALID Timeline to
 * the render stage — which is what an end-to-end pipeline test actually checks — without
 * dragging ffmpeg into CI. `bun run demo` uses the real renderer; this is for `demo:mock`.
 */
export default defineProvider<"render", Record<never, never>>({
  meta: {
    id: "mock/render", stage: "render", backend: "mock",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.1, version: "1.1.0", // 1.1.0: either IR version; records which, and what it needs
  },
  params: z.strictObject({}),
  isAvailable: async () => ({ ok: true }),
  async *run(units, _params, ctx) {
    for (const unit of units) {
      const parsed = Timeline.safeParse(unit.input.timeline);
      if (!parsed.success) {
        yield { unitId: unit.unitId, ok: false, error: `invalid timeline: ${parsed.error.message}` };
        continue;
      }
      // Read through v2 so one summary covers both versions.
      const timeline = upgrade(parsed.data);
      const durationMs = timeline.segments.reduce((t, s) => t + s.durationMs, 0);

      // A manifest of what a real render WOULD have consumed, so the e2e test can diff it.
      const videoPath = ctx.artifactPath("render", unit.unitId, unit.inputHash, "mock.json");
      await mkdir(dirname(videoPath), { recursive: true });
      const body = JSON.stringify({
        version: parsed.data.version,
        requirements: [...requirements(parsed.data)],
        canvas: timeline.canvas,
        durationMs,
        // The base track's pictures, in order: what each shot shows first.
        shots: timeline.segments.flatMap((s) => s.shots).map((s) => {
          const e = s.elements[0];
          return e?.kind === "image" || e?.kind === "video" ? e.assetId : e?.kind;
        }),
        captionCount: timeline.segments.reduce((n, s) => n + s.captions.cues.length, 0),
        audioTracks: timeline.audio.length,
      }, null, 2);
      await writeFile(videoPath, body);

      yield {
        unitId: unit.unitId, ok: true, paths: [videoPath],
        out: { videoPath, durationMs, bytes: Buffer.byteLength(body) },
      };
    }
  },
});
