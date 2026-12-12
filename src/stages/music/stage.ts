import { defineStage, unit } from "@core/stage.ts";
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

export default defineStage<"music">({
  kind: "music",
  upstream: ["tts"],
  io: { in: MusicIn, out: MusicOut },

  async plan(upstream, ctx) {
    // Upstream is a flat list of artifacts, filtered by stage — the same shape
    // compose reads.
    const durationMs = upstream
      .filter((a) => a.stage === "tts")
      .reduce((total, a) => total + Number((a.out as { durationMs?: number } | null)?.durationMs ?? 0), 0);
    // No narration, no bed. A silent film with a drone under it is a different
    // product, and nothing has asked for one.
    if (durationMs <= 0) return [];

    return [unit("music-0000", {
      durationMs: Math.round(durationMs) + FILM_BREATH_MS,
      // One word, from the request's language-neutral default for now. A
      // Direction will own this (docs/plans/03-direction.md); until then the
      // bed is the same calm one for every film, which is still better than
      // silence and is honest about being a default.
      mood: "calm",
      gainDb: -17,
    }, ctx.seed)];
  },
});
