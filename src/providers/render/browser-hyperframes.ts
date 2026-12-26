import { mkdir, stat } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";
import { defineProvider } from "@core/provider.ts";
import { spawnStdinPipe } from "@core/spawn-pipe.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { stageComposition } from "@shared/composition/stage.ts";
import { loadBrand } from "@shared/brand.ts";
import { contractProblems } from "@shared/composition/contract.ts";
import { renderFrames } from "@shared/frame-loop.ts";
import { audioFilter } from "@shared/audio-graph.ts";
import { openComposition } from "@shared/browser-page.ts";
import { extractFootage, withFootage, type Footage } from "@shared/footage.ts";
import "@stages/render/schema.ts";

/**
 * Renders the Timeline as HTML, in a browser, one frame at a time.
 *
 * The second renderer, and therefore the first real test of the renderer seam
 * (ADR 0005, ADR 0011): `01-architecture` has claimed for months that swapping
 * renderers costs "one provider file plus the compositions", and nothing had ever
 * tried it.
 *
 * Why a browser at all, when ffmpeg already works: ffmpeg can pan and zoom a still
 * and burn a caption, and that is the ceiling. Anything with layers, transitions,
 * type that moves, or two things on screen at once is a composition, and the web
 * is the composition engine this machine already has. ADR 0014 rules out
 * GENERATING video with a local model; it says nothing about drawing one.
 *
 * It is deterministic because the page is: the HyperFrames contract (adopted, not
 * their CLI) bans the clock, the dice, timers and the network, so frame n is
 * exactly the page with its paused timeline seeked to n/fps. `contractProblems`
 * refuses to render a composition that breaks those rules rather than producing a
 * video that is subtly different every time.
 *
 * Chrome is the one this machine already has — `playwright-core` downloads
 * nothing. Frames are piped to ffmpeg rather than written out: 1080p PNGs at
 * 30fps are gigabytes a minute for pixels that exist only to be encoded.
 */
export default defineProvider<"render", {
  crf: number; preset: string; scale: number; chrome: string; brand: string;
}>({
  meta: {
    id: "browser/hyperframes", stage: "render", backend: "browser",
    // A headless Chrome holding one 1080p page. Measured at ~0.5 GB; it is not
    // heavy, but it is not free either, and the Governor's only input is this
    // number.
    ramGB: 0.8, heavy: false, costPerUnit: 0, quality: 0.85, // 2.9.0: the mix at -14 LUFS (quality plan 2); a short caption line holds into the silence after it. 2.8.0: the pill runs ascender line to descender line, 0.12 em clear. 2.7.0: caption presets pop / pill / plate placed by the face's real advances, as libass burns them (caption-presets.ts); Shorts-sized type. 2.6.0: an image with parallax layers is drawn as two sliding layers (motion B). 2.5.0: pill captions in the kit's colours inside a Short's safe area; a picture of another shape is drawn whole over a blur of itself. 2.4.0: the page timeline is anime.js under our wrapper, not GSAP (ADR 0028); the brand kit (faces, colours) is in the page. 2.3.0: a baked effect that follows `camera` is carried
    // by the clip's camera path; a `blur` video is drawn over a blurred fill of its own frame (plan 07 S14). 2.2.0: captions on a dark plate, and beside a drawn narrator, never across it. 2.1.0: draws blocks (ADR 0022). 2.0.0: draws video elements from
    // frames ffmpeg extracts, never from Chrome's own seek (ADR 0023). 1.3.0: draws IR v2 — elements,
    // overlays, transitions, caption styles, trimmed audio (ADR 0017); a v1 is the same page. 1.2.0: captions are lines with the spoken word lit, and seams blur-swap
    // instead of cutting. 1.1.0: the composition's transform order, caption
    // timing and visibility were all wrong — the HTML had never been rendered.
    // 2.10.0: every stack falls back to the vendored Noto Sans Devanagari for Devanagari (ADR 0032).
    // 2.11.0: the bed is ducked under the voice (ADR 0035).
    version: "2.11.0",
  },
  params: z.strictObject({
    crf: z.number().int().min(0).max(51).default(23),
    preset: z.string().default("veryfast"),
    /**
     * Render at a fraction of the canvas and let ffmpeg scale up. Screenshot cost
     * is roughly linear in pixels, so 0.5 is about four times faster — the same
     * trade `genScale` makes for FLUX, and the right one while iterating.
     */
    scale: z.number().min(0.1).max(1).default(1),
    /** Empty means: find the Chrome this machine already has. */
    chrome: z.string().default(""),
    /** The channel's look: `brands/<id>.yaml` — name, colours, faces, caption style. A channel swaps that one file. */
    brand: z.string().regex(/^[a-z][a-z0-9-]*$/u).default("neutral"),
  }),

  async isAvailable() {
    const bin = await resolveFfmpeg().catch(() => undefined);
    if (bin === undefined) return { ok: false, reason: "ffmpeg not found" };
    return { ok: true };
  },

  async *run(units, params, ctx) {
    const bin = await resolveFfmpeg();

    for (const unit of units) {
      const started = Date.now();
      // Visible to the catch below: ffmpeg's own words are the first thing anyone
      // wants when a render fails, and they were being discarded.
      const lastComplaints: string[] = [];
      try {
        const { timeline } = unit.input;
        const { fps } = timeline.canvas;
        const durationMs = timeline.segments.reduce((t, s) => t + s.durationMs, 0);

        const outPath = ctx.artifactPath("render", unit.unitId, unit.inputHash, "mp4");
        await mkdir(dirname(outPath), { recursive: true });

        // The page is written beside the run, not into the artifact store: it is
        // scratch, and recording it would leave a dangling path after `rm -rf runs/`.
        const { page, html } = await stageComposition(
          join(ctx.workDir, `composition-${unit.unitId}`), timeline, assetBase(ctx.artifactsDir), (h) => h, loadBrand(params.brand));
        const problems = contractProblems(html);
        if (problems.length > 0) {
          // Refused, not rendered. A composition that breaks the contract produces
          // a video that is subtly different every time, which is worse than none.
          throw new Error(`composition breaks its contract:\n  ${problems.join("\n  ")}`);
        }

        // One filtergraph, not -vf alongside -filter_complex: ffmpeg refuses to
        // take both for the same stream, and says so in a sentence the provider
        // was throwing away. The last stderr lines are reported now, because a
        // render that fails at frame 1124 must say why.
        const scale = `[0:v]scale=${timeline.canvas.width}:${timeline.canvas.height}:flags=lanczos[v]`;
        // Each clip delayed to where it belongs, then mixed — see audio-graph.ts.
        const mix = audioFilter(timeline.audio);

        const sink = spawnStdinPipe(bin.path, [
          "-y", "-hide_banner", "-nostdin",
          // `-c:v mjpeg` is not optional: the screenshots are JPEG, and a pipe
          // gives ffmpeg nothing to probe, so without it the input has no decoder
          // and the filtergraph has nothing to bind to. Its complaint said exactly
          // that, once the provider stopped discarding stderr.
          "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(fps), "-i", "-",
          ...timeline.audio.flatMap((t) => [
            "-i", assetPath(ctx.artifactsDir, timeline.assets[t.assetId] ?? t.assetId),
          ]),
          "-filter_complex", mix === undefined ? scale : `${scale};${mix}`,
          "-map", "[v]",
          // No -shortest. The video is as long as the timeline; the narration is
          // a set of clips scattered along it, and the shortest of those is not
          // the length of the film. That flag cut the first working render from
          // thirty-seven seconds to seven.
          ...(mix === undefined ? [] : ["-map", "[a]", "-c:a", "aac"]),
          "-c:v", "libx264", "-preset", params.preset, "-crf", String(params.crf),
          "-pix_fmt", "yuv420p", outPath,
        ], (line) => {
          lastComplaints.push(line);
          if (lastComplaints.length > 12) lastComplaints.shift();
        });

        // The viewport is the composition's own size and `scale` is the device
        // pixel ratio. Shrinking the viewport instead photographs the top-left
        // corner of a page that is still laid out at full size — which is what
        // this did at first, and the captions at the bottom centre simply were
        // not in the picture.
        const browser = await openComposition({
          url: `file://${page}`,
          width: timeline.canvas.width, height: timeline.canvas.height,
          deviceScaleFactor: params.scale,
          ...(params.chrome === "" ? {} : { executablePath: params.chrome }),
        });

        try {
          // Frames for every video element, extracted into this run's scratch: ~120 KB
          // a frame at 1080p (measured), so only the ranges the Timeline uses.
          const footage: Footage | undefined = timeline.version === 2
            ? await extractFootage(timeline, (id) => assetPath(ctx.artifactsDir, timeline.assets[id] ?? id),
              join(ctx.workDir, "frames", unit.unitId), params.scale)
            : undefined;
          if (footage !== undefined && footage.frames > 0) {
            ctx.report(unit.unitId, `footage: ${footage.frames} frames from ${footage.placements.length} clip(s) in ${footage.ms} ms`);
          }
          let last = 0;
          await renderFrames({
            source: footage === undefined || footage.frames === 0 ? browser : withFootage(browser, footage, fps), sink, durationMs, fps,
            ...(ctx.signal === undefined ? {} : { signal: ctx.signal }),
            onProgress: (frame, total) => {
              // One line a second, not one a frame: 2900 lines is not progress.
              if (frame - last < fps && frame !== total) return;
              last = frame;
              ctx.report(unit.unitId, `frame ${frame}/${total}`);
            },
          });
        } finally {
          await browser.close();
        }

        const { size } = await stat(outPath);
        yield {
          unitId: unit.unitId, ok: true, paths: [outPath],
          out: { videoPath: outPath, durationMs, bytes: size },
        };
      } catch (err) {
        ctx.report(unit.unitId, `browser render failed after ${Date.now() - started}ms`);
        for (const line of lastComplaints) ctx.report(unit.unitId, `ffmpeg: ${line}`);
        yield { unitId: unit.unitId, ok: false, error: String(err) };
      }
    }
  },
});

const assetBase = (artifactsDir: string): string =>
  `file://${isAbsolute(artifactsDir) ? artifactsDir : join(process.cwd(), artifactsDir)}`;

const assetPath = (artifactsDir: string, rel: string): string =>
  isAbsolute(rel) ? rel : join(artifactsDir, rel);
