import type { CaptionCue } from "@core/timeline.ts";
import { assTime } from "@shared/ass.ts";
import { DEVANAGARI, type BrandKit } from "@shared/brand.ts";
import { hasDevanagari } from "@shared/narration.ts";
import { captionZone } from "@shared/composition/caption-zone.ts";
import { devanagariMetrics, placeCaptions, PRESET, turnEndMs, type RoundBox, type CaptionPreset } from "@shared/composition/caption-presets.ts";

/**
 * The caption presets burned by ffmpeg, from the same layout the browser draws
 * (caption-presets.ts): every word its own event at `\an7\pos`, every pill and plate a
 * `\p1` vector shape — rounded, padded, exactly where the layout put it. Not BorderStyle 3,
 * whose box is libass's own idea of the word: square, low, and over its neighbours.
 *
 * libass sizes a face by its OS/2 win ascent + descent, not its em, so `\fs` is the em
 * times that cell, and a word's top is its baseline less the win ascent.
 */
const f = (n: number): string => n.toFixed(1);
/** `#rrggbb` as ASS `&HBBGGRR&`. */
const bgr = (hex: string): string => `&H${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}&`.toUpperCase();
const esc = (t: string): string => t.replace(/\\/gu, "\\\\").replace(/\{/gu, "\\{").replace(/\}/gu, "\\}");

/** A rounded rectangle from (0,0), corners as cubic Béziers (k: a quarter circle). */
function roundRect(b: RoundBox): string {
  const { w, h } = b;
  const r = Math.min(b.r, w / 2, h / 2);
  const k = r * (1 - 0.5523);
  return `m ${f(r)} 0 l ${f(w - r)} 0 b ${f(w - k)} 0 ${f(w)} ${f(k)} ${f(w)} ${f(r)} l ${f(w)} ${f(h - r)} ` +
    `b ${f(w)} ${f(h - k)} ${f(w - k)} ${f(h)} ${f(w - r)} ${f(h)} l ${f(r)} ${f(h)} b ${f(k)} ${f(h)} 0 ${f(h - k)} 0 ${f(h - r)} ` +
    `l 0 ${f(r)} b 0 ${f(k)} ${f(k)} 0 ${f(r)} 0`;
}

export function presetAss(
  cues: ReadonlyArray<CaptionCue>, canvas: { width: number; height: number }, kit: BrandKit, preset: CaptionPreset,
): string {
  const { metrics: m, groups } = placeCaptions(cues, canvas, captionZone(canvas, "bottom", []), kit, preset);
  const hi = bgr(kit.colours.highlight);
  const event = (layer: number, from: number, to: number, text: string): string =>
    `Dialogue: ${layer},${assTime(from)},${assTime(to)},W,,0,0,0,,${text}`;
  const shape = (b: RoundBox, colour: string, alpha: string): string =>
    `{\\an7\\pos(${f(b.x)},${f(b.y)})\\bord0\\shad0\\1c${colour}\\1a&H${alpha}&\\p1}${roundRect(b)}`;

  const deva = devanagariMetrics(kit);
  const events = groups.flatMap((g) => {
    // `\\b<weight>`: Bold would pick the 700 file of a face whose kit names 800.
    const bord = `${f(PRESET.outline[preset] * g.size)}\\b${kit.fonts.caption.weight}`;
    const plate = g.plate === undefined ? [] : [event(0, g.startMs, g.endMs,
      shape(g.plate, bgr(kit.colours.ink), Math.round((1 - PRESET.plate.alpha) * 255).toString(16).padStart(2, "0").toUpperCase()))];
    return [...plate, ...g.words.flatMap((w, j) => {
      const until = turnEndMs(g, j);
      // A Hindi word is drawn in Noto (ADR 0032): named, since libass would pick a system
      // face, and sized and placed by Noto's own win cell so its baseline is the layout's.
      const hindi = hasDevanagari(w.text);
      const wm = hindi ? deva : m;
      const fs = (g.size * (wm.winAscent + wm.winDescent)).toFixed(2);
      const fn = hindi ? `\\fn${DEVANAGARI.family}` : "";
      const at = `\\an7\\pos(${f(w.x)},${f(w.baseline - wm.winAscent * g.size)})\\fs${fs}\\bord${bord}${fn}`;
      const plain = (from: number, to: number) => (to > from ? [event(1, from, to, `{${at}}${esc(w.text)}`)] : []);
      if (preset === "pill") {
        const pill = g.pills[j];
        return [...(pill === undefined ? [] : [event(0, w.startMs, until, shape(pill, hi, "00"))]), ...plain(g.startMs, g.endMs)];
      }
      // pop grows about the word's centre, as the browser's transform-origin does.
      const lit = preset === "pop"
        ? `\\an5\\pos(${f(w.x + w.width / 2)},${f(w.baseline + ((wm.winDescent - wm.winAscent) / 2) * g.size)})\\fs${fs}\\bord${bord}${fn}` +
          `\\fscx${Math.round(PRESET.popScale * 100)}\\fscy${Math.round(PRESET.popScale * 100)}`
        : at;
      return [...plain(g.startMs, w.startMs), event(2, w.startMs, until, `{${lit}\\1c${hi}}${esc(w.text)}`), ...plain(until, g.endMs)];
    })];
  });

  return [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${canvas.width}`, `PlayResY: ${canvas.height}`, "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour," +
      " Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: W,${kit.fonts.caption.family},48,&H00FFFFFF,&H00000000,&H00000000,0,0,1,2,0,7,0,0,0,1`,
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events, "",
  ].join("\n");
}
