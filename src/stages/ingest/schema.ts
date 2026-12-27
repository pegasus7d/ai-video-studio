import { z } from "zod";
import { Measured } from "@core/timeline.ts";

/**
 * One supplied clip (plan 07 §4.4, ADR 0023): its name in the run's `video/` folder
 * and its content hash. The sha256 is what makes an upload something hashed — replace
 * the file under the same name and everything downstream goes stale. The folder is
 * not in it, so moving a project re-probes nothing (the same reason compose keeps
 * asset paths relative).
 */
export const IngestIn = z.strictObject({
  name: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
});

/** What the clip IS, as ffprobe reads it, and where its untouched copy lives. */
export const IngestOut = z.strictObject({
  /** The file name it was supplied as: what a person calls it ("the drone shot"). */
  name: z.string().min(1),
  /** The clip itself, in the artifact store. Not transcoded. */
  clipPath: z.string().min(1),
  durationMs: z.number().int().positive(),
  fps: z.number().positive(),
  vfr: z.boolean(),
  /** As seen, after `rotation`. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  hasAudio: z.boolean(),
  measured: Measured.optional(),
});

// Registers the kind. core/stage-kinds.ts stays empty and is never edited.
declare module "@core/stage-kinds.ts" {
  interface StageKinds {
    ingest: { in: z.infer<typeof IngestIn>; out: z.infer<typeof IngestOut> };
  }
}
