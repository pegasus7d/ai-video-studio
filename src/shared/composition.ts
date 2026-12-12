import type { TimelineV1 as Timeline } from "@core/timeline.ts";
import { motionScript } from "@shared/composition/motion.ts";
import { RUNTIME_SCRIPTS } from "@shared/composition/runtime.ts";
import { CAPTION_BACKING, groupIntoLines } from "@shared/composition/caption-lines.ts";

/**
 * Our Timeline IR, as a HyperFrames composition.
 *
 * Their contract (docs/reference/html-schema.mdx in the reference checkout): plain
 * HTML sized in real pixels, `data-start` / `data-duration` / `data-track-index` on
 * each clip, and a PAUSED timeline (ADR 0027) registered on `window.__timelines` under the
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
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/gu, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

export function toComposition(timeline: Timeline, opts: CompositionOptions): string {
  const { width, height } = timeline.canvas;
  const seg = timeline.segments[0];
  if (seg === undefined) throw new Error("toComposition: timeline has no segments");

  const asset = (id: string): string => `${opts.assetBase}/${timeline.assets[id] ?? id}`;

  // No inline transform: the timeline owns every transform it touches (contract rule 6).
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
  const moving = (opts.motion ?? "standard") !== "none";
  const { tweens, cueTweens, lookTweens } = motionScript(seg, opts.motion ?? "standard", lines);

  // The LOOK, over everything: grain and a vignette.
  //
  // Reading HyperFrames' own warm-grain example, what separates their films
  // from ours is not only motion — their composition is layers, and one is a
  // grain texture at 15% over the whole frame. A 1280px generation upscaled to
  // 1920 is clean, flat and faintly plastic; grain and a vignette are what make
  // it read as film rather than as a render. It costs nothing and needs no IR.
  //
  // Their grain runs on `animation: ... steps(1) infinite`. Ours cannot: a CSS
  // animation is driven by wall-clock time and we render by SEEKING a paused
  // timeline, so it would freeze on one frame or — worse — depend on how long
  // the screenshot took. Ours is stepped from the timeline.
  const look = moving ? `
      <div data-look="" id="look">
        <div id="look-grain"></div>
        <div id="look-vignette"></div>
      </div>` : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    ${RUNTIME_SCRIPTS}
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
        text-shadow: 0 2px 10px rgba(0,0,0,.9); ${CAPTION_BACKING}
      }
      /* The line is readable; the word being spoken is the one lit. Dimmed
         rather than hidden, so the sentence is there to be read ahead. */
      .cue b { font-weight: 700; color: rgba(255,255,255,.55); }

      /* Over everything, never timed: the look is not a clip because it is
         never not there. */
      #look { position: absolute; inset: 0; pointer-events: none; z-index: 50; }
      #look-grain {
        position: absolute; inset: -50%; opacity: .14;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='220'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 1 0 0 0 -.4'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      }
      /* A vignette does most of the work of a grade: it puts the subject in the
         middle of a frame instead of in the middle of a rectangle. */
      #look-vignette {
        position: absolute; inset: 0;
        background: radial-gradient(ellipse at center,
          rgba(0,0,0,0) 45%, rgba(0,0,0,.28) 78%, rgba(0,0,0,.52) 100%);
      }
    </style>
  </head>
  <body>
    <!-- The root is the composition, not a clip: it declares the video's length
         and never starts or stops. Giving it data-start made the contract lint
         read it as a timed element that nothing shows or hides. -->
    <div id="root" data-composition-id="main"
         data-duration="${secs(seg.durationMs)}" data-width="${width}" data-height="${height}">${clips}${cues}${look}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const timeline = window.__timeline();${tweens}${cueTweens}${lookTweens}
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
