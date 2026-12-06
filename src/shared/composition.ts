import type { Timeline } from "@core/timeline.ts";
import { kenBurnsTransform } from "@shared/composition/transform.ts";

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
}

/** Their schema counts in seconds; ours in milliseconds. */
const secs = (ms: number): string => String(Math.round(ms) / 1000);

/** Narration is model output and ends up in the DOM. */
function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/gu, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] ?? c));
}

const same = (a: { x: number; y: number; w: number; h: number }, b: typeof a): boolean =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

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

  // A caption is a CLIP, with the text as a child. They were class="cue", which
  // the contract does not time at all: every cue in a real video — 192 of them —
  // would have been on screen at once, over every shot, for the whole film.
  // The child exists because rule 5 forbids animating a clip's own visibility.
  const cues = seg.captions.map((cue, i) => `
      <div id="cue-${i}" class="clip cue" data-start="${secs(cue.startMs)}"
           data-duration="${secs(cue.endMs - cue.startMs)}" data-track-index="2"
        ><span>${escapeHtml(cue.text)}</span></div>`).join("");

  // A tween per moving shot. A shot whose from and to match gets none: a no-op tween
  // is work for the engine and noise for anyone reading the output.
  const tweens = seg.shots.map((s) => {
    const start = secs(s.startMs);
    const end = secs(s.startMs + s.durationMs);
    // Visibility is on the timeline too, so a seek to any time fully determines
    // the frame — the property the whole frame-by-frame approach rests on.
    const show = `
      timeline.set("#${s.id} img", { autoAlpha: 1 }, ${start});
      timeline.set("#${s.id} img", { autoAlpha: 0 }, ${end});`;
    if (same(s.from, s.to)) {
      return `${show}
      timeline.set("#${s.id} img", { transform: "${kenBurnsTransform(s.from)}" }, ${start});`;
    }
    return `${show}
      timeline.fromTo("#${s.id} img",
        { transform: "${kenBurnsTransform(s.from)}" },
        { transform: "${kenBurnsTransform(s.to)}", duration: ${secs(s.durationMs)}, ease: "none" },
        ${start});`;
  }).join("");

  const cueTweens = seg.captions.map((cue, i) => `
      timeline.set("#cue-${i} span", { autoAlpha: 1 }, ${secs(cue.startMs)});
      timeline.set("#cue-${i} span", { autoAlpha: 0 }, ${secs(cue.endMs)});`).join("");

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
        font: 700 ${Math.round(height * 0.059)}px ui-sans-serif, sans-serif;
        color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,.85);
      }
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
