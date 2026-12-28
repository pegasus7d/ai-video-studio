import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { ComposeIn, ComposeOut } from "@stages/compose/schema.ts";
import { buildTimeline, type ComposeInput, SCENE_AIR_MS } from "@stages/compose/build.ts";
import { buildFootage } from "@stages/compose/footage.ts";
import { IngestOut } from "@stages/ingest/schema.ts";
import { TranscribeOut } from "@stages/transcribe/schema.ts";
import { withCharacter } from "@stages/compose/character.ts";
import { LipsyncOut } from "@stages/lipsync/schema.ts";
import { VideoOut } from "@stages/video/schema.ts";
import { animatedBeats, clipOwners, paintedBeats } from "@shared/animate.ts";
import { withAnimation } from "@stages/compose/animate.ts";
import { checkTimeline } from "@shared/film-check/timeline.ts";
import { withBlocks } from "@shared/overlays.ts";
import { withEffects } from "@shared/effects.ts";
import { analysisOf, effectFindings } from "@stages/compose/analysis.ts";
import { checkDemo } from "@shared/film-check/demo.ts";
import { checkNarrator } from "@shared/film-check/narrator.ts";
import { FinishOut } from "@stages/finish/schema.ts";
import { ImageOut } from "@stages/image/schema.ts";
import { MusicOut } from "@stages/music/schema.ts";
import { soundsOf, withSounds } from "@stages/compose/sounds.ts";
import { SttOut } from "@stages/stt/schema.ts";
import { TtsOut } from "@stages/tts/schema.ts";
import { focusOf } from "@shared/saliency.ts";
import { onScript } from "@shared/narration.ts";
import { wordsOver } from "@shared/speech.ts";

const pad = (n: number) => String(n).padStart(4, "0");
const indexOf = (unitId: string) => Number(unitId.split("-").at(-1));

export default defineStage<"compose">({
  kind: "compose",
  pure: true,
  // 1.5.0: a pause cut out of a clip goes to 0.25 s, by what is heard, and fades. 1.4.0: a joined clip left at an end of the film takes back the sound it had under its neighbour. 1.3.0: an i2v clip plays once at speed, then the still makes its camera move (ADR 0029).
  // 1.2.0: every shot over 4 s is split, not only an overlong one. 1.1.0: an overlong shot is several moves over its picture (sub-shots.ts).
  version: "1.5.0",
  upstream: ["beats", "tts", "stt", "image", "music", "sfx", "ingest", "transcribe", "lipsync", "landmarks", "matte", "camera", "video", "finish"],
  optional: ["beats", "tts", "stt", "image", "music", "sfx", "ingest", "transcribe", "lipsync", "landmarks", "matte", "camera", "video", "finish"], // a narrated film has no footage, a footage film no beats
  io: { in: ComposeIn, out: ComposeOut },

  async plan(upstream, ctx) {
    const beatsArtifact = upstream.find((a) => a.stage === "beats");
    const ingested = upstream.filter((a) => a.stage === "ingest").sort((a, b) => a.unitId.localeCompare(b.unitId));
    if (beatsArtifact === undefined && ingested.length > 0) {
      // A footage project (ADR 0023): no narration, the clips end to end.
      const assets: Record<string, string> = {};
      const said = new Map(upstream.filter((a) => a.stage === "transcribe").map((a) => [indexOf(a.unitId), outOf(a, TranscribeOut).words]));
      const clips = ingested.map((a) => {
        const o = outOf(a, IngestOut);
        const assetId = `clip-${pad(indexOf(a.unitId))}`;
        assets[assetId] = relative(ctx.artifactsDir, o.clipPath);
        const words = said.get(indexOf(a.unitId));
        return { assetId, name: o.name, durationMs: o.durationMs, hasAudio: o.hasAudio,
          ...(o.measured === undefined ? {} : { measured: o.measured }), ...(words === undefined ? {} : { words }) };
      });
      // Clip ops only when there are some, and the analysis only when one is an effect, so a plain cut's input hash is what it was.
      const clipOps = ctx.request.edits.clips;
      const bed = upstream.find((a) => a.stage === "music");
      if (bed !== undefined) assets["bed"] = relative(ctx.artifactsDir, outOf(bed, MusicOut).audioPath);
      const effects = clipOps?.some((o) => o.op === "effect") === true;
      return [unit("compose-0000", {
        canvas: ctx.request.canvas, beats: [], assets, clips, leadInMs: 0, tailMs: 0, ...(ctx.request.captions === undefined ? {} : { captions: ctx.request.captions }),
        ...(clipOps === undefined || clipOps.length === 0 ? {} : { clipOps }),
        ...(bed === undefined ? {} : { bed: { assetId: "bed", gainDb: outOf(bed, MusicOut).gainDb } }),
        ...(effects ? { analysis: analysisOf(upstream, ctx.artifactsDir) } : {}),
      }, ctx.seed)];
    }
    if (beatsArtifact === undefined) throw new Error("compose.plan: no beats artifact upstream, and no clips");

    const byIndex = <T>(stage: string, parse: (a: (typeof upstream)[number]) => T) =>
      new Map(upstream.filter((a) => a.stage === stage).map((a) => [indexOf(a.unitId), parse(a)]));

    const tts = byIndex("tts", (a) => outOf(a, TtsOut));
    const stt = byIndex("stt", (a) => outOf(a, SttOut));
    const image = byIndex("image", (a) => outOf(a, ImageOut));
    // Present only when a profile routes `lipsync`: then the narrator is drawn.
    const lipsync = byIndex("lipsync", (a) => outOf(a, LipsyncOut));
    // Present for the pictures the animate level picked and the model made (ADR 0027), one per picture (ADR 0030).
    const video = byIndex("video", (a) => outOf(a, VideoOut));
    // The same clips finished (ADR 0042); one that was not plays as it was.
    const finished = byIndex("finish", (a) => outOf(a, FinishOut).clipPath);
    const told = outOf(beatsArtifact, BeatsOut).beats;
    const owners = clipOwners(told.flatMap((b) => { const p = image.get(b.index); return p === undefined ? [] : [{ index: b.index, key: p.source ?? p.imagePath }]; }),
      [...animatedBeats(told.map((b) => b.index), ctx.request.animate, ctx.request.edits.shots), ...paintedBeats(told, image, ctx.request.edits.shots)]);

    const assets: Record<string, string> = {};
    const beats = told.map((beat) => {
      const audio = tts.get(beat.index);
      const picture = image.get(beat.index);
      const talks = beat.shot?.talk !== undefined && video.has(beat.index); // with no clip nothing else says the line, so the recording is heard
      if (audio === undefined && beat.shot?.talk === undefined) throw new Error(`compose.plan: no tts for beat ${beat.index}`);
      if (picture === undefined) throw new Error(`compose.plan: no image for beat ${beat.index}`);

      const audioAsset = `nar-${pad(beat.index)}`;
      const imageAsset = `img-${pad(beat.index)}`;
      // Relative to the shared artifact store, not to this run: an absolute path would
      // put the machine's directory layout into the content hash, and a run-relative one
      // would dangle as soon as the producing run is cleaned up.
      if (audio !== undefined && !talks) assets[audioAsset] = relative(ctx.artifactsDir, audio.audioPath);
      assets[imageAsset] = relative(ctx.artifactsDir, picture.imagePath);
      // The person's extra pictures for this beat, when they gave more than there are beats.
      const moreImageAssets = (picture.morePaths ?? []).map((p, n) => {
        assets[`${imageAsset}-${n + 1}`] = relative(ctx.artifactsDir, p);
        return `${imageAsset}-${n + 1}`;
      });

      const mouth = lipsync.get(beat.index)?.mouth;
      const owner = owners.get(beat.index);
      const moving = owner === undefined ? undefined : video.get(owner);
      const animAsset = `anim-${pad(owner ?? beat.index)}`;
      if (moving !== undefined) assets[animAsset] = relative(ctx.artifactsDir, finished.get(owner!) ?? moving.clipPath);
      // ponytail: English keeps whisper's words (they match); other languages caption the script's (ADR 0032).
      const heard = stt.get(beat.index)?.words ?? [];
      const words = ctx.request.language === "en" ? heard : onScript(beat.text, heard);
      return {
        index: beat.index, text: beat.text, imageAsset,
        // Where characters talk, the clip has the voice already (ADR 0044, 0054): the recording is not laid again, and times only the words.
        ...(audio === undefined || talks ? {} : { audioAsset, audioDurationMs: audio.durationMs }),
        ...(beat.shot?.seconds === undefined ? {} : { seconds: beat.shot.seconds }), ...(beat.shot?.start === undefined || audio === undefined || talks ? {} : { airMs: [...SCENE_AIR_MS] as [number, number] }),
        ...(moreImageAssets.length === 0 ? {} : { moreImageAssets }),
        ...(picture.source !== undefined && picture.source === image.get(beat.index - 1)?.source ? { held: true } : {}),
        words: !talks ? words : moving?.speech === undefined ? [] : wordsOver(words, moving.speech),
        ...(mouth === undefined ? {} : { mouth }),
        ...(mouth === undefined || beat.gesture === undefined ? {} : { gesture: beat.gesture }),
        ...(moving === undefined ? {} : { animation: { assetId: animAsset, durationMs: moving.durationMs, ...(moving.frames === undefined ? {} : { frames: moving.frames }) } }),
      };
    });

    // The bed, if a music provider made one. Optional on purpose: a profile
    // that routes `music: [none]` produces a film exactly as it was before,
    // and the ffmpeg path keeps working either way.
    const bedArtifact = upstream.find((a) => a.stage === "music");
    const bedOut = bedArtifact === undefined ? undefined : outOf(bedArtifact, MusicOut);
    if (bedOut !== undefined) assets["bed"] = relative(ctx.artifactsDir, bedOut.audioPath);

    const sounds = soundsOf(upstream, ctx, assets);
    return [unit("compose-0000",
      {
        canvas: ctx.request.canvas, beats, assets, edits: ctx.request.edits,
        ...(lipsync.size === 0 ? {} : { character: [...lipsync.values()][0]!.characterId }),
        // captions.md: a caption on screen at zero reads as part of the
        // player. motion.md: the final line holds two seconds, because it is
        // the one still being read when the picture goes.
        leadInMs: 300,
        tailMs: 2000,
        ...(ctx.request.captions === undefined ? {} : { captions: ctx.request.captions }),
        ...(bedOut === undefined ? {} : { bed: { assetId: "bed", gainDb: bedOut.gainDb } }),
        ...(sounds === undefined ? {} : { sounds }),
      },
      ctx.seed)];
  },

  async *run(units, ctx) {
    for (const u of units) {
      try {
        const { clips } = u.input;
        const input: ComposeInput = u.input;
        // A footage film is built from its clips; a still film may carry a narrator.
        const still = clips === undefined ? await stillFilm(input, ctx.artifactsDir) : undefined;
        const base = still === undefined ? buildFootage({ ...u.input, clips: clips! })
          : withSounds(withAnimation(withCharacter(still, input), input), still, input.sounds, (m) => ctx.report(u.unitId, m));
        // Blocks go on last, above a cursor they do not move; none, and this is the film it was.
        const timeline = withEffects(withBlocks(base, input.edits), u.input.clipOps, u.input.analysis);
        const timelinePath = ctx.artifactPath("compose", u.unitId, u.inputHash, "json");
        await mkdir(dirname(timelinePath), { recursive: true });
        await writeFile(timelinePath, JSON.stringify(timeline, null, 2));

        // Measured here because this is where the film first exists as a whole.
        // Nothing in this project used to score its own output, so the only
        // detector of a fifteen-second shot or a caption that flashes was the
        // person watching it afterwards. Notes, not errors: a weak film is a
        // film, and refusing to render it would help nobody.
        // ponytail: the Timeline rules read v1 (the still film, before narrator or blocks); a v2
        // film also gets the demo rules here, and pixels (S3) for the rest.
        const findings = [...(still === undefined ? [] : checkTimeline(still, u.input.captions !== "off").filter((f) => f.rule !== "film_silent" || input.beats.some((b) => b.audioAsset !== undefined))),
          ...(timeline.version === 2 ? [...checkDemo(timeline), ...(u.input.captions === "off" ? [] : checkNarrator(timeline)), ...effectFindings(timeline, u.input.analysis, ctx.artifactsDir)] : [])];
        for (const f of findings.slice(0, 8)) {
          ctx.report(u.unitId, `${f.level} ${f.rule} · ${f.message}`);
        }

        yield { unitId: u.unitId, ok: true, paths: [timelinePath], out: { timelinePath, timeline, ...(u.input.captions === undefined ? {} : { captions: u.input.captions }) } };
      } catch (err) {
        yield { unitId: u.unitId, ok: false, error: String(err) };
      }
    }
  },
});

/** The still film; built again with each split picture's focus only when a shot was split, so no other film reads a pixel. */
async function stillFilm(input: ComposeInput, artifactsDir: string) {
  const first = buildTimeline(input);
  const split = [...new Set(first.segments.flatMap((s) => s.shots).filter((s) => /-m\d+$/u.test(s.id)).map((s) => s.assetId))];
  if (split.length === 0) return first;
  const at = (rel: string) => (isAbsolute(rel) ? rel : join(artifactsDir, rel));
  return buildTimeline(input, Object.fromEntries(await Promise.all(split.map(async (id) => [id, await focusOf(at(input.assets[id] ?? id))]))));
}
