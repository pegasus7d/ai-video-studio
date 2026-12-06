import type { Timeline, Shot } from "@core/timeline.ts";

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

/** Ken Burns as a CSS transform: the inverse of the normalised source rect. */
function transformFor(r: Shot["from"]): string {
  const scale = 1 / r.w;
  return `translate(${(-r.x * 100).toFixed(3)}%, ${(-r.y * 100).toFixed(3)}%) scale(${scale.toFixed(4)})`;
}

const same = (a: Shot["from"], b: Shot["to"]): boolean =>
  a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

export function toComposition(timeline: Timeline, opts: CompositionOptions): string {
  const { width, height } = timeline.canvas;
  const seg = timeline.segments[0];
  if (seg === undefined) throw new Error("toComposition: timeline has no segments");

  const asset = (id: string): string => `${opts.assetBase}/${timeline.assets[id] ?? id}`;

  const clips = seg.shots.map((shot) => `
      <section id="${shot.id}" class="clip" data-start="${secs(shot.startMs)}"
               data-duration="${secs(shot.durationMs)}" data-track-index="1">
        <img src="${asset(shot.assetId)}" alt=""
             style="transform: ${transformFor(shot.from)}" />
      </section>`).join("");

  const cues = seg.captions.map((cue, i) => `
      <div id="cue-${i}" class="cue" data-start="${secs(cue.startMs)}"
           data-duration="${secs(cue.endMs - cue.startMs)}" data-track-index="2"
        >${escapeHtml(cue.text)}</div>`).join("");

  // A tween per moving shot. A shot whose from and to match gets none: a no-op tween
  // is work for the engine and noise for anyone reading the output.
  const tweens = seg.shots.filter((s) => !same(s.from, s.to)).map((s) => `
      timeline.fromTo("#${s.id} img",
        { transform: "${transformFor(s.from)}" },
        { transform: "${transformFor(s.to)}", duration: ${secs(s.durationMs)}, ease: "none" },
        ${secs(s.startMs)});`).join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      body { margin: 0; background: #000; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
      .clip { position: absolute; inset: 0; overflow: hidden; }
      .clip img { width: 100%; height: 100%; object-fit: cover; transform-origin: 0 0; }
      .cue {
        position: absolute; left: 0; right: 0; bottom: ${Math.round(height * 0.11)}px;
        text-align: center; font: 700 ${Math.round(height * 0.059)}px system-ui, sans-serif;
        color: #fff; text-shadow: 0 2px 8px rgba(0,0,0,.85);
      }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0"
         data-duration="${secs(seg.durationMs)}" data-width="${width}" data-height="${height}">${clips}${cues}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const timeline = gsap.timeline({ paused: true });${tweens}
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
