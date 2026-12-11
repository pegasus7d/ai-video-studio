import { mkdir, writeFile } from "node:fs/promises";
import { dirname, relative } from "node:path";
import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ComposeIn, ComposeOut } from "@stages/compose/schema.ts";
import { buildTimeline, type ComposeInput } from "@stages/compose/build.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { withBlocks } from "@shared/overlays.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { MusicOut } from "@stages/music/schema.ts";
import { SttOut } from "@stages/stt/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";

const pad = (n: number) => String(n).padStart(4, "0");
const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));

export default defineStage<"compose">({
  kind: "compose",
  pure: true,
  upstream: ["beats", "tts", "stt", "image", "music"],
  io: { in: ComposeIn, out: ComposeOut },

  async plan(upstream, ctx) {
    const beatsArtifact = upstream.find((a) => a.stage === "beats");
    if (beatsArtifact === undefined) throw new Error("compose.plan: no beats artifact upstream");

    const byIndex = <T>(stage: string, parse: (a: (typeof upstream)[number]) => T) =>
      new Map(upstream.filter((a) => a.stage === stage).map((a) => [indexOf(a.unitId), parse(a)]));

    const tts = byIndex("tts", (a) => outOf(a, TtsOut));
    const stt = byIndex("stt", (a) => outOf(a, SttOut));
    const image = byIndex("image", (a) => outOf(a, ImageOut));

    const assets: Record<string, string> = {};
    const beats = outOf(beatsArtifact, BeatsOut).beats.map((beat) => {
      const audio = tts.get(beat.index);
      const picture = image.get(beat.index);
      if (audio === undefined) throw new Error(`compose.plan: no tts for beat ${beat.index}`);
      if (picture === undefined) throw new Error(`compose.plan: no image for beat ${beat.index}`);

      const audioAsset = `nar-${pad(beat.index)}`;
      const imageAsset = `img-${pad(beat.index)}`;
      // Relative to the shared artifact store, not to this run: an absolute path would
      // put the machine's directory layout into the content hash, and a run-relative one
      // would dangle as soon as the producing run is cleaned up.
      assets[audioAsset] = relative(ctx.artifactsDir, audio.audioPath);
      assets[imageAsset] = relative(ctx.artifactsDir, picture.imagePath);

      return {
        index: beat.index, text: beat.text,
        audioAsset, audioDurationMs: audio.durationMs, imageAsset,
        words: stt.get(beat.index)?.words ?? [],
      };
    });

    // The bed, if a music provider made one. Optional on purpose: a profile
    // that routes `music: [none]` produces a film exactly as it was before,
    // and the ffmpeg path keeps working either way.
    const bedArtifact = upstream.find((a) => a.stage === "music");
    const bedOut = bedArtifact === undefined ? undefined : outOf(bedArtifact, MusicOut);
    if (bedOut !== undefined) assets["bed"] = relative(ctx.artifactsDir, bedOut.audioPath);

    return [unit("compose-0000",
      {
        canvas: ctx.request.canvas, beats, assets, edits: ctx.request.edits,
        // captions.md: a caption on screen at zero reads as part of the
        // player. motion.md: the final line holds two seconds, because it is
        // the one still being read when the picture goes.
        leadInMs: 300,
        tailMs: 2000,
        ...(bedOut === undefined ? {} : { bed: { assetId: "bed", gainDb: bedOut.gainDb } }),
      },
      ctx.seed)];
  },

  async *run(units, ctx) {
    for (const u of units) {
      try {
        // Blocks go on last, above a cursor they do not move; none, and this is the v1 it was.
        const input: ComposeInput = u.input;
        const still = buildTimeline(input);
        const timeline = withBlocks(still, input.edits);
        const timelinePath = ctx.artifactPath("compose", u.unitId, u.inputHash, "json");
        await mkdir(dirname(timelinePath), { recursive: true });
        await writeFile(timelinePath, JSON.stringify(timeline, null, 2));

        // Measured here because this is where the film first exists as a whole.
        // Nothing in this project used to score its own output, so the only
        // detector of a fifteen-second shot or a caption that flashes was the
        // person watching it afterwards. Notes, not errors: a weak film is a
        // film, and refusing to render it would help nobody.
        for (const f of checkTimeline(still).slice(0, 8)) {
          ctx.report(u.unitId, `${f.level} ${f.rule} · ${f.message}`);
        }

        yield { unitId: u.unitId, ok: true, paths: [timelinePath], out: { timelinePath, timeline } };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});
