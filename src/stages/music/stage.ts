import type { ClipOp } from "@core/clip-ops.ts";
import { outOf } from "@core/manifest.ts";
import { defineStage, unit } from "@core/stage.ts";
import { musicOf } from "@shared/clip-said.ts";
import { SILENT_SHOT_MS } from "@shared/dialogue.ts";
import { BeatsOut } from "@stages/beats/schema.ts";
import { MusicIn, MusicOut } from "@stages/music/schema.ts";

/**
 * One bed for the whole film.
 *
 * Upstream is `tts`, because the bed has to be as long as the narration and
 * the narration's length is only known once it has been spoken. Planning from
 * the script's word count would guess, and a bed that ends before the voice
 * does is worse than no bed.
 */
/**
 * Compose's lead-in (300 ms) and tail (2 s), which the film holds beyond the narration.
 * A bed as long as the voice alone left the last 2 s silent (quality plan 2, F4); this
 * one runs to the film's end and its own fade lands there. The video stage keeps the
 * same sum (`BREATH_MS`).
 */
const FILM_BREATH_MS = 300 + 2000;

/** As long as the clips can be: an edit that cuts them needs no other bed, only slow motion a longer one. */
function underClips(upstream: ReadonlyArray<{ stage: string; out: unknown }>, ops: ReadonlyArray<ClipOp>): { durationMs: number; mood: string } | undefined {
  const asked = musicOf(ops);
  if (asked === undefined) return undefined;
  const slowest = Math.min(1, ...ops.flatMap((o) => (o.op === "speed" ? [o.rate] : [])));
  return { durationMs: Math.ceil(lengthOf(upstream, "ingest") / slowest), mood: asked.mood ?? "calm" };
}

const lengthOf = (upstream: ReadonlyArray<{ stage: string; out: unknown }>, stage: string): number =>
  upstream.filter((a) => a.stage === stage).reduce((total, a) => total + Number((a.out as { durationMs?: number } | null)?.durationMs ?? 0), 0);

export default defineStage<"music">({
  kind: "music",
  upstream: ["tts", "ingest", "beats"],
  optional: ["tts", "ingest", "beats"], // a narrated film has no clips, a film of clips no voice
  io: { in: MusicIn, out: MusicOut },

  async plan(upstream, ctx) {
    // Upstream is a flat list of artifacts, filtered by stage — the same shape
    // compose reads.
    const durationMs = lengthOf(upstream, "tts");
    const clips = durationMs > 0 ? undefined : underClips(upstream, ctx.request?.edits?.clips ?? []);
    if (clips !== undefined && clips.durationMs > 0) return [unit("music-0000", { ...clips, gainDb: -17 }, ctx.seed)];
    // No narration, no bed. A silent film with a drone under it is a different
    // product, and nothing has asked for one.
    if (durationMs <= 0) return [];
    // A shot in which nobody speaks (ADR 0044) has no recording, and is still time in the film.
    const beats = upstream.find((a) => a.stage === "beats");
    const silent = beats === undefined ? 0 : outOf(beats, BeatsOut).beats.filter((b) => b.shot?.talk !== undefined && b.shot.talk.voice === undefined).length;

    return [unit("music-0000", {
      durationMs: Math.round(durationMs) + silent * SILENT_SHOT_MS + FILM_BREATH_MS,
      // One word, from the request's language-neutral default for now. A
      // Direction will own this (docs/plans/03-direction.md); until then the
      // bed is the same calm one for every film, which is still better than
      // silence and is honest about being a default.
      mood: "calm",
      gainDb: -17,
    }, ctx.seed)];
  },
});
