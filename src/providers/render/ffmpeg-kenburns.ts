import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { buildAss, DEFAULT_ASS_STYLE, type CaptionMode } from "@shared/ass.ts";
import { presetAss } from "@shared/ass-presets.ts";
import { isPreset } from "@shared/composition/caption-presets.ts";
import { FONTS_DIR, loadBrand } from "@shared/brand.ts";
import { mixGain } from "@shared/audio-graph.ts";
import { buildRenderArgs } from "@shared/ffmpeg.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { downgrade, requirements } from "@core/timeline-upgrade.ts";
import "@stages/render/schema.ts";

/**
 * Stills + Ken Burns + burned ASS captions, straight out of ffmpeg. This ships the
 * long-form body; the browser renderer stays deferred because it only improves shorts
 * and intros (06-build-order, Deferred).
 */
export default defineProvider<"render", {
  crf: number; preset: string; captions: boolean;
  fit: "cover" | "contain" | "blur"; captionMode?: CaptionMode | "pop" | "pill" | "plate" | undefined; brand: string;
}>({
  meta: {
    id: "ffmpeg/kenburns", stage: "render", backend: "ffmpeg",
    // 1.6.0: the pill runs from the face's ascender line to its descender line, 0.12 em clear each side.
    // 1.5.0: the caption presets (pop, pill, plate) from the layout the browser draws: words
    // placed by the face's real advances, pills and plates as rounded \p shapes, Shorts-sized
    // type, and no word split across a group (run_mxkhpf9a: a square lilac box, "-s—and").
    // 1.4.0: captions follow the brand kit — pills of 2-4 words in a Short's safe area,
    // as the browser draws them (run_mxkf2akz burned one small bare word at a time).
    // 1.3.0: takes the IR union (ADR 0017); a v2 asking for nothing renders as its
    // v1, anything else is refused by name. Same output for v1 — but its logic changed.
    // 1.7.0: the mix at -14 LUFS (quality plan 2); a short caption line holds into the silence after it.
    // 1.8.0: a Devanagari word is drawn in the vendored Noto Sans Devanagari, by its own cell (ADR 0032).
    // 1.9.0: BT.709 converted and tagged, 320k stereo, the mix levelled by one measured gain (ADR 0034).
    // 1.10.0: the bed is ducked under the voice (ADR 0035). 1.11.0: both.
    ramGB: 0.5, heavy: false, costPerUnit: 0, quality: 0.7, version: "1.11.0",
  },
  params: z.strictObject({
    crf: z.number().int().min(0).max(51).default(18),
    preset: z.string().default("medium"),
    captions: z.boolean().default(true),
    /**
     * plain shows one cue at a time; karaoke lights each word as it is spoken,
     * using the word timings Whisper already produces.
     *
     * Default plain: every video so far used it, and a caption style is a taste
     * decision rather than an upgrade.
     */
    captionMode: z.enum(["plain", "karaoke", "pop", "pill", "plate"]).optional(),
    /** The brand kit (`brands/<id>.yaml`): its caption style when `captionMode` is unset, its face and highlight for the presets. */
    brand: z.string().regex(/^[a-z][a-z0-9-]*$/u).default("neutral"),
    /** cover crops to fill, contain letterboxes, blur fills the margins with a
     *  blurred enlargement. Supplied photos want contain or blur; generated images
     *  made at canvas size want cover. */
    fit: z.enum(["cover", "contain", "blur"]).default("cover"),
  }),
  async isAvailable() {
    try {
      const bin = await resolveFfmpeg();
      return bin.hasLibass
        ? { ok: true }
        : { ok: false, reason: `${bin.path} has no libass; burned captions need \`brew install ffmpeg-full\`` };
    } catch (err) {
      return { ok: false, reason: String(err) };
    }
  },
  async *run(units, params, ctx) {
    const bin = await resolveFfmpeg();

    for (const unit of units) {
      const started = Date.now();
      try {
        // The honest refusal (ADR 0017): a film this cannot draw is declined, saying what
        // it needs, so the chain falls through to a renderer that can — never a render with
        // its crossfades silently turned into cuts. Declined, not failed: the run shows a note.
        const need = requirements(unit.input.timeline);
        if (need.size > 0) {
          yield { unitId: unit.unitId, ok: false, declined: true, error: `this timeline needs ${[...need].join(", ")}, which ffmpeg/kenburns cannot draw; route render to browser/hyperframes` };
          continue;
        }
        const timeline = downgrade(unit.input.timeline);
        const outPath = ctx.artifactPath("render", unit.unitId, unit.inputHash, "mp4");
        await mkdir(dirname(outPath), { recursive: true });

        const assetPaths = new Map(
          Object.entries(timeline.assets).map(([id, rel]) => [
            id, isAbsolute(rel) ? rel : join(ctx.artifactsDir, rel),
          ]),
        );

        let assPath: string | undefined;
        const cues = timeline.segments.flatMap((s) => s.captions);
        if (params.captions && cues.length > 0) {
          if (!bin.hasLibass) throw new Error(`${bin.path} cannot burn captions: built without libass`);
          assPath = join(ctx.workDir, `${unit.unitId}.ass`);
          const kit = loadBrand(params.brand);
          const mode = params.captionMode ?? kit.captions.style;
          await writeFile(assPath, isPreset(mode) ? presetAss(cues, timeline.canvas, kit, mode) : buildAss(cues, {
            ...DEFAULT_ASS_STYLE, playResX: timeline.canvas.width, playResY: timeline.canvas.height,
          }, mode));
        }

        const gainDb = await mixGain(bin.path, timeline.audio, timeline.audio.map((t) => assetPaths.get(t.assetId) ?? t.assetId), ctx.signal);
        const args = buildRenderArgs({
          gainDb,
          timeline, assetPaths, assPath, outPath,
          crf: params.crf, preset: params.preset, fit: params.fit, fontsDir: resolve(FONTS_DIR),
        });
        await runOrThrow(bin.path, args, { signal: ctx.signal });

        const { size } = await stat(outPath);
        const durationMs = timeline.segments.reduce((t, s) => t + s.durationMs, 0);
        // Only the mp4 is an artifact. The .ass is scratch in workDir, which is
        // disposable — recording it would leave a dangling path after `rm -rf runs/`,
        // the same failure the provider-scoped artifact store was introduced to fix.
        yield {
          unitId: unit.unitId, ok: true, paths: [outPath],
          out: { videoPath: outPath, durationMs, bytes: size },
        };
      } catch (err) {
        ctx.report(unit.unitId, `render failed after ${Date.now() - started}ms`);
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});
