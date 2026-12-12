import { FILL_BG_CSS, FILL_SCRIPT } from "@shared/composition/fill.ts";
import type { TimelineV2 } from "@core/timeline.ts";
import type { Element } from "@core/timeline-elements.ts";
import { requirements, type Requirement } from "@core/timeline-upgrade.ts";
import { escapeHtml, type CompositionOptions } from "@shared/composition.ts";
import { CAPTION_BACKING, groupIntoLines } from "@shared/composition/caption-lines.ts";
import { presetHtml } from "@shared/composition/caption-preset-html.ts";
import { isPreset, placeCaptions } from "@shared/composition/caption-presets.ts";
import { captionPx, captionZone } from "@shared/composition/caption-zone.ts";
import { captionTweens, elementTweens, shotTweens, type Placed, type ShotPlan } from "@shared/composition/v2-motion.ts";
import { characterMarkup } from "@shared/composition/v2-character.ts";
import { blockHead, blockMarkup, blockMounts, blocksFor, paramsOf } from "@shared/composition/v2-blocks.ts";
import { bakedFor, tracksReader } from "@shared/composition/v2-bake.ts";
import { RUNTIME_SCRIPTS } from "@shared/composition/runtime.ts";
import { brandHead } from "@shared/brand.ts";

/**
 * Timeline v2 as a HyperFrames composition (ADR 0017, ADR 0018).
 *
 * The base track is one clip per shot, holding its elements; a shot the next one
 * transitions into stays on screen under it for the transition's length. Overlays
 * are clips of their own above the base. Captions are lines, as in v1.
 *
 * DOM ids are generated (`s0`, `e3`) and the IR's ids ride along escaped in
 * `data-shot` / `data-el`: an id is model-reachable text, and a quote in one would
 * otherwise break out of an attribute or a selector.
 *
 * A v2 that needs nothing new never comes here — the renderer draws it as the v1 it
 * is, so a still film is the same HTML whichever version carried it.
 */
export const BROWSER_DRAWS: ReadonlySet<Requirement> = new Set(["elements", "transitions", "captionMotion", "audioTrim", "video", "character", "blocks", "parallax"]);

const secs = (ms: number): string => String(Math.round(ms) / 1000);
const pct = (v: number): string => `${(v * 100).toFixed(4)}%`;

export function toCompositionV2(t: TimelineV2, opts: CompositionOptions): string {
  const cannot = [...requirements(t)].filter((r) => !BROWSER_DRAWS.has(r));
  if (cannot.length > 0) {
    throw new Error(`this timeline needs ${cannot.join(", ")}, which browser/hyperframes cannot draw yet: ` +
      "every requirement this renderer knows is drawn; this one is new");
  }
  const [seg, ...more] = t.segments;
  if (seg === undefined || more.length > 0) throw new Error("toCompositionV2: draws exactly one segment");
  const { width, height } = t.canvas;
  const asset = (id: string): string => escapeHtml(`${opts.assetBase}/${t.assets[id] ?? id}`);
  const all = [...seg.shots.flatMap((s) => s.elements), ...seg.overlays];
  const blocks = blocksFor(all);

  let n = 0;
  const placed: Placed[] = [];
  const element = (e: Element, startMs: number, endMs: number): string => {
    const dom = `e${n++}`;
    placed.push({ dom, element: e, startMs, endMs });
    const f = e.frame;
    return `
        <div class="el" id="${dom}" data-el="${escapeHtml(e.id)}"
             style="left:${pct(f.x)};top:${pct(f.y)};width:${pct(f.w)};height:${pct(f.h)};z-index:${e.z}"
          ><div class="in" id="${dom}i">${e.kind === "block" ? blockMarkup(e, blocks) : content(e, asset)}</div></div>`;
  };

  const shots = [...seg.shots].sort((a, b) => a.startMs - b.startMs);
  const plans: ShotPlan[] = [];
  const base = shots.map((s, i) => {
    const into = shots[i + 1]?.transitionIn;
    const holdMs = into === undefined || into.kind === "cut" ? 0 : into.durationMs;
    const startMs = seg.startMs + s.startMs;
    const endMs = startMs + s.durationMs + holdMs;
    plans.push({ dom: `s${i}`, startMs, endMs, into: s.transitionIn });
    // An element that lasts to its shot's end lasts through the hold too.
    const els = s.elements.map((e) => {
      const end = e.startMs + e.durationMs === s.durationMs ? endMs : startMs + e.startMs + e.durationMs;
      return element(e, startMs + e.startMs, end);
    }).join("");
    return `
      <section id="s${i}" class="clip" data-shot="${escapeHtml(s.id)}" data-start="${secs(startMs)}"
               data-duration="${secs(endMs - startMs)}" data-track-index="1" style="z-index:${i + 1}">
        <div class="body" id="s${i}b">${els}
        </div>
      </section>`;
  }).join("");

  const overlays = seg.overlays.map((e) => {
    const startMs = seg.startMs + e.startMs;
    return `
      <section class="clip" data-start="${secs(startMs)}" data-duration="${secs(e.durationMs)}"
               data-track-index="3" style="z-index:${1000 + e.z}">${element(e, startMs, startMs + e.durationMs)}
      </section>`;
  }).join("");

  const { placement, groupWords } = seg.captions;
  // A track that chose no style takes the kit's (brands/<id>.yaml).
  const style = seg.captions.style === "plain" && opts.brand !== undefined ? opts.brand.captions.style : seg.captions.style;
  // The column captions are centred in: 80% of the width, or the side a narrator is not on.
  const zone = captionZone(t.canvas, placement, seg.overlays);
  // A preset (pop, pill, plate) needs the kit's face: laid out once, as libass burns it.
  const kit = opts.brand;
  const laid = kit !== undefined && isPreset(style) ? placeCaptions(seg.captions.cues, t.canvas, zone, kit, style) : undefined;
  const preset = laid !== undefined && kit !== undefined && isPreset(style) ? presetHtml(laid, kit, style) : undefined;
  const lines = laid?.groups ?? groupIntoLines(seg.captions.cues, { maxWords: groupWords });
  const cues = preset?.cues ?? lines.map((line, i) => `
      <div id="cue-${i}" class="clip cue ${placement} ${style}" data-start="${secs(line.startMs)}"
           data-duration="${secs(line.endMs - line.startMs)}" data-track-index="2"
        ><span>${line.words.map((w, j) => `<b id="cue-${i}-w${j}">${escapeHtml(w.text)}</b>`).join(" ")}</span></div>`).join("");

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${width}, height=${height}" />
    ${RUNTIME_SCRIPTS}
    <style>
      body { margin: 0; background: #000; }
      #root { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; }
      .clip { position: absolute; inset: 0; overflow: hidden; }
      /* Visibility on children, never on a clip (contract rule 5). */
      .body { position: absolute; inset: 0; visibility: hidden; }
      .el { position: absolute; overflow: hidden; visibility: hidden; }
      .in { position: absolute; inset: 0; }
      .in img { position: absolute; inset: 0; width: 100%; height: 100%; transform-origin: 0 0; }
      /* Parallax (motion B): Ken Burns moves the pair; each layer is 5% wider each side (track_depth.py MARGIN) and slides. */
      .in .kbw { position: absolute; inset: 0; transform-origin: 0 0; } .in .px { position: absolute; top: 0; bottom: 0; left: -5%; right: -5%; }
      .fit-cover { object-fit: cover; } .fit-contain { object-fit: contain; }
      /* The person of the matte sandwich: the clip through its grey mask (footage.ts sets it per frame).
         The mask spans the element box; an effect's person layer gets the clip's own on-screen box (S14), so it is exact. */
      .in img.matted { mask-mode: luminance; mask-size: 100% 100%; mask-repeat: no-repeat; -webkit-mask-size: 100% 100%; }
      .in img.bg { ${FILL_BG_CSS} }
      .solid { position: absolute; inset: 0; }
      .text { margin: 0; height: 100%; display: flex; align-items: center; justify-content: center; text-align: center;
              color: #fff; font: 700 ${Math.round(height * 0.06)}px ui-sans-serif, sans-serif; text-shadow: 0 2px 10px rgba(0,0,0,.8); }
      .text.title { font-size: ${Math.round(height * 0.09)}px; }
      .text.label, .text.lowerThird { font-size: ${Math.round(height * 0.045)}px; justify-content: flex-start; }
      .cue { display: flex; justify-content: center; align-items: flex-end; padding-bottom: ${Math.round(height - zone.y - zone.height)}px; z-index: 2000;
             left: ${Math.round(zone.x)}px; right: ${Math.round(width - zone.x - zone.width)}px; }
      .cue.center { align-items: center; padding-bottom: 0; }
      .cue span { visibility: hidden; max-width: 100%; text-align: center; line-height: 1.25;
                  font: 700 ${captionPx(t.canvas)}px ui-sans-serif, sans-serif; text-shadow: 0 2px 10px rgba(0,0,0,.9);
                  ${CAPTION_BACKING} }
      .cue b { display: inline-block; color: #fff; }
      .cue.karaoke b { color: rgba(255,255,255,.55); }${preset?.css ?? ""}
    </style>${opts.brand === undefined ? "" : brandHead(opts.brand)}${blockHead(blocks, all)}
  </head>
  <body>
    <div id="root" data-composition-id="main"
         data-duration="${secs(seg.durationMs)}" data-width="${width}" data-height="${height}">${base}${overlays}${cues}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const timeline = window.__timeline();${FILL_SCRIPT}${shotTweens(plans)}${elementTweens(placed, t.canvas)}${preset === undefined ? captionTweens(lines, style === "plate" ? "plain" : style) : captionTweens(lines, "plain") + preset.tweens}${blockMounts(placed, blocks, (e, b, ms) =>
        bakedFor(e, b, paramsOf(e, b), ms, t.canvas.fps, tracksReader(opts.assetBase, t.assets)))}
      window.__timelines.main = timeline;
    </script>
  </body>
</html>
`;
}

function content(e: Element, asset: (id: string) => string): string {
  switch (e.kind) {
    case "character": return characterMarkup(e);
    case "image": {
      const src = asset(e.assetId);
      const p = e.parallax;
      if (p !== undefined) {
        const fit = `fit-${e.fit === "contain" ? "contain" : "cover"}`;
        return `<div class="kb kbw"><div class="px b"><img class="${fit}" src="${asset(p.background)}" alt="" /></div>` +
          `<div class="px f"><img class="${fit}" src="${asset(p.foreground)}" alt="" /></div></div>`;
      }
      // "blur" is contain over a blurred, darkened cover of the same picture. A full-frame
      // "cover" gets the same when the picture's shape is not the canvas's (fill.ts).
      if (e.fit === "blur") return `<img class="bg" src="${src}" alt="" /><img class="kb fit-contain" src="${src}" alt="" />`;
      const full = e.frame.x === 0 && e.frame.y === 0 && e.frame.w === 1 && e.frame.h === 1;
      return `${full && e.fit === "cover" ? `<img class="bg" hidden src="${src}" alt="" />` : ""}<img class="kb fit-${e.fit}" src="${src}" alt="" />`;
    }
    case "text": return `<p class="text ${e.role}">${escapeHtml(e.text)}</p>`;
    // Empty on purpose: the renderer puts the extracted frame in before each shot (footage.ts).
    // "blur" as for an image: the frame contained, over a blurred cover of the same frame.
    // A camera move (a cinemagraph's, ADR 0030) is drawn on the picture <img>, as on a still.
    case "video": return e.fit === "blur" && e.matte === undefined
      ? `<img class="vid bg" alt="" /><img class="vid${e.kenBurns === undefined ? "" : " kb"} fit-contain" alt="" />`
      : `<img class="vid${e.kenBurns === undefined ? "" : " kb"} fit-${e.fit === "blur" ? "contain" : e.fit}${e.matte === undefined ? "" : " matted"}" alt="" />`;
    case "solid": return `<div class="solid" style="background:${e.color};opacity:${e.opacity}"></div>`;
    default: throw new Error(`toCompositionV2: cannot draw a ${e.kind} element`);
  }
}
