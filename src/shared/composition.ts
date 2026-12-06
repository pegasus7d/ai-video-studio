import type { Timeline } from "@core/timeline.ts";
import { motionScript } from "@shared/composition/motion.ts";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";

/**
 * Our Timeline IR, as a HyperFrames composition.
 *
 * Their contract (docs/reference/html-schema.mdx in the reference checkout): plain
 * HTML sized in real pixels, `data-start` / `data-duration` / `data-track-index` on
 * each clip, and a PAUSED GSAP timeline registered on `window.__timelines` under the
 * composition id. The engine seeks that timeline per frame and screenshots.
 *
 * Pure string building, so it lives in shared/ and can be tested without a browser.
 * It is also the seam test ADR 0005 claims already happened: `01-architecture` says
 * swapping renderers "cost one provider file plus the compositions", but no second
 * renderer has ever existed. If this needed changes in core/ or pipeline/, the seam
 * has leaked.
 */
export interface CompositionOptions {
  /** URL prefix the rendered page resolves assets against. */
  readonly assetBase: string;
  /**
   * How much the picture moves. `"none"` renders what ffmpeg renders — a Ken
   * Burns push and a hard cut — which is the honest comparison and the fallback
   * if motion ever makes a render unwatchable.
   */
  readonly motion?: "none" | "standard";
}



/** Their schema counts in seconds; ours in milliseconds. */
const secs = (ms: number): string => String(Math.round(ms) / 1000);

/** Narration is model output and ends up in the DOM. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/gu, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

export function toComposition(timeline: Timeline, opts: CompositionOptions): string {
  const { width, height } = timeline.canvas;
  const seg = timeline.segments[0];
  if (seg === undefined) throw new Error("toComposition: timeline has no segments");

  const asset = (id: string): string => `${opts.assetBase}/${timeline.assets[id] ?? id}`;

  // No inline transform: GSAP owns every transform it touches (contract rule 6).
  // An inline one and a tween on the same element fight, and which wins depends on
  // load order.
  const clips = seg.shots.map((shot) => `
      <section id="${shot.id}" class="clip" data-start="${secs(shot.startMs)}"
               data-duration="${secs(shot.durationMs)}" data-track-index="1">
        <img src="${asset(shot.assetId)}" alt="" />
      </section>`).join("");

  // A caption is a LINE, not a word.
  //
  // The first browser renders put one word on screen at a time — "light", alone,
  // centred in a 1920x1080 frame — because the IR carries one cue per word and
  // this rendered exactly that. A line is what a person reads; the word being
  // spoken is lit inside it.
  //
  // Each line is a CLIP, with its words as children. They were class="cue" once,
  // which the contract does not time at all: all 192 cues of a real video would
  // have been on screen together, over every shot, for the whole film. The
  // children exist because rule 5 forbids animating a clip's own visibility.
  const lines = groupIntoLines(seg.captions, {});
  const cues = lines.map((line, i) => `
      <div id="cue-${i}" class="clip cue" data-start="${secs(line.startMs)}"
           data-duration="${secs(line.endMs - line.startMs)}" data-track-index="2"
        ><span>${line.words.map((w, j) =>
          `<b id="cue-${i}-w${j}">${escapeHtml(w.text)}</b>`).join(" ")}</span></div>`).join("");

  // A tween per moving shot. A shot whose from and to match gets none: a no-op tween
  // is work for the engine and noise for anyone reading the output.
  const { tweens, cueTweens } = motionScript(seg, opts.motion ?? "standard", lines);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <script src="vendor/gsap.min.js"></script>
    <style>
      body { margin: 0; background: #000; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
      /* Visibility lives on the CHILD, never on the clip (contract rule 5). The
         first version hid the clip itself and showed the child — and a hidden
         parent wins, so every caption was in the DOM, on the timeline, and
         invisible in all 1124 frames. */
      .clip { position: absolute; inset: 0; overflow: hidden; }
      .clip img {
        width: 100%; height: 100%; object-fit: cover; transform-origin: 0 0;
        visibility: hidden;
      }
      .cue { display: flex; align-items: flex-end; justify-content: center;
             padding-bottom: ${Math.round(height * 0.11)}px; }
      .cue span {
        visibility: hidden;
        max-width: 80%; text-align: center; line-height: 1.25;
        font: 700 ${Math.round(height * 0.052)}px ui-sans-serif, sans-serif;
        text-shadow: 0 2px 10px rgba(0,0,0,.9);
      }
      /* The line is readable; the word being spoken is the one lit. Dimmed
         rather than hidden, so the sentence is there to be read ahead. */
      .cue b { font-weight: 700; color: rgba(255,255,255,.55); }
    </style>
  </head>
  <body>
    <!-- The root is the composition, not a clip: it declares the video's length
         and never starts or stops. Giving it data-start made the contract lint
         read it as a timed element that nothing shows or hides. -->
    <div id="root" data-composition-id="main"
         data-duration="${secs(seg.durationMs)}" data-width="${width}" data-height="${height}">${clips}${cues}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const timeline = gsap.timeline({ paused: true });${tweens}${cueTweens}
      window.__timelines.main = timeline;
    </script>
  </body>
</html>
`;
}

/**
 * What this IR cannot say, named by the thing that wanted to say it.
 *
 * The more valuable half of this module. Each entry is a specification for the
 * Timeline's next version, derived from attempting a real translation rather than
 * guessed at a whiteboard.
 */
export function unsupported(timeline: Timeline): string[] {
  const gaps: string[] = [];
  const seg = timeline.segments[0];
  if (seg === undefined) return gaps;

  gaps.push(
    "layers: a Shot holds ONE assetId, so nothing can sit over anything — no lower " +
    "thirds, no logo, no two images composited. Shot would need an array of elements " +
    "with a track index rather than a single asset.",
  );
  gaps.push(
    "transitions: shots abut at startMs + durationMs and the IR has no word for what " +
    "happens between them — no crossfade, wipe or dip. Needs either a transition on " +
    "the boundary or overlapping shots, which the segment's own invariant forbids.",
  );
  gaps.push(
    "captions are a flat array on the segment with absolute times, not elements " +
    "belonging to a shot, so a caption cannot be animated, positioned or styled per " +
    "shot. Making text animate means captions become first-class elements.",
  );
  gaps.push(
    "per-element motion: `from` and `to` describe a rect over the whole frame, so " +
    "motion applies to the image and nothing else. Animating a title in, or moving " +
    "one layer while another holds, has nowhere to live.",
  );
  if (timeline.audio.some((a) => a.role === "music")) {
    gaps.push(
      "a music track spans shots, which a per-shot renderer cannot cut at a shot " +
      "boundary — it has to be mixed after the clips are joined.",
    );
  }
  return gaps;
}
