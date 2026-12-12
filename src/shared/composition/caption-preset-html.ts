import type { BrandKit } from "@shared/brand.ts";
import { PRESET, turnEndMs, type RoundBox, type CaptionPreset, type PlacedCaptions } from "@shared/composition/caption-presets.ts";

/**
 * The caption presets in a HyperFrames page, at the coordinates libass burns them at
 * (ass-presets.ts): the group's span at its bounding box (for `plate`, the plate), each
 * word placed in it, its line box the face's hhea ascent +
 * descent so its baseline lands where the layout put it; pills and the plate are
 * rounded boxes of the same px. Ids keep the page's convention — the group `cue-<i>`
 * (shown and hidden by the page's own caption tweens), its words `cue-<i>-w<j>`.
 */
const px = (n: number): string => `${n.toFixed(2)}px`;
const box = (b: RoundBox): string =>
  `left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${b.w.toFixed(1)}px;height:${b.h.toFixed(1)}px;border-radius:${b.r.toFixed(1)}px`;
const bbox = (bs: ReadonlyArray<RoundBox>): RoundBox => {
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y, r: 0 };
};
const escapeHtml = (s: string): string => s.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");

export function presetHtml(placed: PlacedCaptions, kit: BrandKit, preset: CaptionPreset): { cues: string; css: string; tweens: string } {
  const m = placed.metrics;
  const ink = kit.colours.ink;
  const rgba = `rgba(${[1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)).join(",")},${PRESET.plate.alpha})`;
  const cues = placed.groups.map((g, i) => {
    const s = g.size;
    // The span is the group's box — the plate itself for `plate` — because every check
    // (film, pixel, narrator) reads a caption's extent off `#cue-<i> span`.
    const bound = g.plate ?? bbox([
      ...g.pills,
      ...g.words.map((w) => {
        const grow = preset === "pop" ? ((PRESET.popScale - 1) / 2) * w.width : 0;
        return { x: w.x - grow, y: w.baseline - (m.capHeight + 0.15) * s * PRESET.popScale, w: w.width + 2 * grow, h: (m.capHeight + 0.4) * s * PRESET.popScale, r: 0 };
      }),
    ]);
    const rel = (b: RoundBox): RoundBox => ({ ...b, x: b.x - bound.x, y: b.y - bound.y });
    // libass scales a word about the centre of its win-metric cell; so does this.
    const origin = (m.ascent - m.winAscent / 2 + m.winDescent / 2) * s;
    const words = g.words.map((w, j) => `<b id="cue-${i}-w${j}" style="left:${px(w.x - bound.x)};top:${px(w.baseline - m.ascent * s - bound.y)};` +
      `width:${px(w.width)};font-size:${px(s)};line-height:${px((m.ascent + m.descent) * s)};` +
      `-webkit-text-stroke-width:${px(2 * PRESET.outline[preset] * s)};transform-origin:50% ${px(origin)}">${escapeHtml(w.text)}</b>`).join("");
    const pills = g.pills.map((b, j) => `<i id="cue-${i}-p${j}" class="pill" style="${box(rel(b))}"></i>`).join("");
    return `
      <div id="cue-${i}" class="clip cue preset ${preset}" data-start="${g.startMs / 1000}"
           data-duration="${(g.endMs - g.startMs) / 1000}" data-track-index="2"><span style="${box(bound)}">${pills}${words}</span></div>`;
  }).join("");

  const css = `
      .cue.preset { left: 0; right: 0; padding: 0; }
      .cue.preset span { position: absolute; display: block; max-width: none; background: none; padding: 0; text-shadow: none; }
      .cue.preset.plate span { background: ${rgba}; }
      .cue.preset b { position: absolute; display: block; white-space: pre; text-align: left; color: #fff; font-kerning: none;
                      font-family: var(--brand-caption-font, ui-sans-serif, sans-serif); font-weight: var(--brand-caption-weight, 800);
                      -webkit-text-stroke-color: #000; paint-order: stroke fill; }
      .cue.preset i { position: absolute; display: block; }
      .cue.preset i.pill { background: ${kit.colours.highlight}; opacity: 0; }
`;

  const at = (sel: string, props: string, ms: number) => `
      timeline.set("${sel}", ${props}, ${Math.round(ms) / 1000});`;
  const tweens = placed.groups.map((g, i) => g.words.map((w, j) => {
    const until = turnEndMs(g, j);
    if (preset === "pill") return at(`#cue-${i}-p${j}`, `{ opacity: 1 }`, w.startMs) + at(`#cue-${i}-p${j}`, `{ opacity: 0 }`, until);
    const lit = preset === "pop" ? `, scale: ${PRESET.popScale}` : "";
    const rest = preset === "pop" ? ", scale: 1" : "";
    return at(`#cue-${i}-w${j}`, `{ color: "${kit.colours.highlight}"${lit} }`, w.startMs) + at(`#cue-${i}-w${j}`, `{ color: "#ffffff"${rest} }`, until);
  }).join("")).join("");

  return { cues, css, tweens };
}
