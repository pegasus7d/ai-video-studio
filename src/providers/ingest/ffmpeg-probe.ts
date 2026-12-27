import { constants } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { measureClip } from "@shared/clip-measure.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { probeFile } from "@shared/video-probe.ts";
import "@stages/ingest/schema.ts";

/**
 * What a supplied clip is (ADR 0023): ffprobe's reading, and the clip itself copied
 * into the artifact store so a film never points at a folder that can be emptied.
 * No transcoding — the renderer extracts only the frames a Timeline uses. The copy
 * is a clone on APFS, so it costs no space until one side changes.
 */
export default defineProvider<"ingest", Record<never, never>>({
  meta: {
    id: "ffmpeg/probe", stage: "ingest", backend: "ffmpeg",
    // A subprocess that reads a header: no model, nothing resident.
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 1, version: "1.5.0",
    // 1.4.0: reads the words shown in a clip, so captions are not drawn over its own.
    // 1.3.0: measures where a clip is spoken in and where anything happens, for "trim the dead air".
    // 1.2.0: measures how loud the clip is, so joined clips play at one level.
    // 1.1.0: records the file name it was supplied as (S7), which the clip listing shows.
  },
  params: z.strictObject({}),
  async isAvailable() {
    const bin = await resolveFfmpeg().catch(() => undefined);
    return bin === undefined ? { ok: false, reason: "ffmpeg not found" } : { ok: true };
  },

  async *run(units, _params, ctx) {
    for (const unit of units) {
      try {
        // The folder is the stage's convention (`video/`, as uploads store it).
        const path = join(ctx.request.fixtureDir, "video", unit.input.name);
        const p = await probeFile(path);
        if (p.durationMs <= 0 || p.width <= 0 || p.height <= 0) throw new Error(`${path}: not a playable video`);
        const measured = await measureClip((await resolveFfmpeg()).path, path, p, ctx.signal);
        const clipPath = ctx.artifactPath("ingest", unit.unitId, unit.inputHash, extname(path).slice(1).toLowerCase());
        await mkdir(dirname(clipPath), { recursive: true });
        await copyFile(path, clipPath, constants.COPYFILE_FICLONE);
        ctx.report(unit.unitId, `${p.width}x${p.height} ${p.fps.toFixed(2)} fps${p.vfr ? " (variable)" : ""}` +
          `${p.rotation === 0 ? "" : `, turned ${p.rotation}°`}, ${p.durationMs} ms, ${p.hasAudio ? "with" : "no"} sound${measured.lufs === undefined ? "" : ` at ${measured.lufs} LUFS`}`);
        yield {
          unitId: unit.unitId, ok: true, paths: [clipPath],
          out: { name: unit.input.name, clipPath, durationMs: p.durationMs, fps: p.fps, vfr: p.vfr, width: p.width, height: p.height,
            rotation: p.rotation, hasAudio: p.hasAudio, measured },
        };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
