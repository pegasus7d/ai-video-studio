import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import "@stages/image/schema.ts";

/**
 * Whoever talks, cut from their sheet and put in the place: the picture of a talking shot that no video
 * model paints. ffmpeg only, about a third of a second each. Their mouth does not move.
 */

/** A sheet is one character on plain grey from three angles, side by side; the second and the third look left. */
const ANGLES = 3;
// ponytail: the grey of both sheets we have, within 3 levels; read it off the corner when a sheet comes on another colour.
const GREY = "0xcccccc";
/** How big, how much of it is above the bottom edge, and which angle, in units of the canvas' short side. */
const FRAMINGS = [
  { angle: 1, height: 1.2, seen: 0.8 }, { angle: 2, height: 1.76, seen: 0.56 },
  { angle: 2, height: 1.2, seen: 0.8 }, { angle: 1, height: 1.76, seen: 0.56 },
] as const;

export default defineProvider<"image", { clear: number }>({
  meta: {
    id: "series/speaker", stage: "image", backend: "ffmpeg",
    ramGB: 0, heavy: false, costPerUnit: 0, quality: 0.5, version: "1.0.0",
  },
  params: z.strictObject({
    /** How much of the place picture, from its top, has nobody in it. Play-park's shows the two children below that. */
    clear: z.number().positive().max(1).default(0.228),
  }),
  async isAvailable() {
    return (await resolveFfmpeg().catch(() => undefined)) === undefined ? { ok: false, reason: "ffmpeg not found" } : { ok: true };
  },
  async *run(units, params, ctx) {
    for (const unit of units) {
      try {
        const { still, speaker, width, height } = unit.input;
        if (still === undefined || speaker === undefined) throw new Error("this shot has nobody who talks: series/speaker is for profiles that write their shots with ollama/h3-dialogue");
        const { path: ffmpeg } = await resolveFfmpeg();
        const out = ctx.artifactPath("image", unit.unitId, unit.inputHash, "png");
        await mkdir(dirname(out), { recursive: true });
        const right = speaker.faces === "right";
        // Two shots share a framing, so an answer is as close as what it answers.
        const f = FRAMINGS[Math.floor(Math.abs(unit.seed) / 2) % FRAMINGS.length]!;
        const tall = Math.round(Math.min(width, height) * f.height);
        const margin = Math.round(width * 0.05);
        await runOrThrow(ffmpeg, ["-v", "error", "-y", "-i", still, "-i", speaker.picture, "-filter_complex", [
          // The empty top of the place, its left behind one of them and its right behind the other, out of focus.
          `[0:v]crop='min(iw,ih*${params.clear}*${width}/${height})':'ow*${height}/${width}':${right ? "0" : "iw-ow"}:0,scale=${width}:${height},gblur=sigma=${Math.min(width, height) / 77}[place]`,
          `[1:v]crop=iw/${ANGLES}:ih*0.673:iw*${f.angle}/${ANGLES}:ih*0.06,format=rgba,colorkey=${GREY}:0.055:0.03,split[c][k]`,
          // The median closes the specks the key leaves in the whites of the eyes.
          "[k]alphaextract,median=radius=5,erosion,gblur=sigma=0.8[mask]",
          `[c][mask]alphamerge,scale=-2:${tall}${right ? ",hflip" : ""}[who]`,
          `[place][who]overlay=x=${right ? margin : `W-w-${margin}`}:y=H-h*${f.seen}`,
        ].join(";"), "-frames:v", "1", out], { signal: ctx.signal });
        yield { unitId: unit.unitId, ok: true, paths: [out], out: { imagePath: out, width, height } };
      } catch (err) {
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
