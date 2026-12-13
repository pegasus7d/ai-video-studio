import { join } from "node:path";
import type { CaptionCue } from "@core/timeline.ts";
import { devanagariFile, FONTS_DIR, fontFile, type BrandKit } from "@shared/brand.ts";
import { groupIntoLines } from "@shared/composition/caption-lines.ts";
import { captionPx, type Zone } from "@shared/composition/caption-zone.ts";
import { fontMetrics, textWidth, type FontMetrics } from "@shared/font-metrics.ts";

/**
 * The caption presets, laid out ONCE, in canvas px, from the caption face's real glyph
 * advances — so libass (ass-presets.ts) and the browser (caption-preset-html.ts) draw each
 * word, pill and plate at the same coordinates instead of each laying text out its own way.
 * run_mxkhpf9a drew the pill as libass's BorderStyle 3 box: square, low, over the word's
 * neighbours, the size of nothing in the browser's version.
 *
 *  - `pop`: no box; the spoken word turns the kit's highlight and grows to 110 %; thick outline.
 *  - `pill`: a rounded pill of the highlight behind the spoken word, from the face's ascender
 *    line to its descender line with `padY` clear each side (p, y, g inside it), padded each end.
 *  - `plate`: one dark translucent rounded plate behind the group; the spoken word is the highlight.
 *
 * A group is 2-4 words that break only between words; rows wrap inside the caption zone,
 * and a word too wide for the zone shrinks its group's type rather than leaving it.
 */
export const CAPTION_PRESETS = ["pop", "pill", "plate"] as const;
export type CaptionPreset = (typeof CAPTION_PRESETS)[number];
export const isPreset = (s: string): s is CaptionPreset => (CAPTION_PRESETS as ReadonlyArray<string>).includes(s);

/** Every length in em of the group's type. */
export const PRESET = {
  padX: 0.25, padY: 0.12, radius: 0.35, popScale: 1.1, rowPitch: 1.2,
  outline: { pop: 0.09, pill: 0.06, plate: 0.05 },
  plate: { padX: 0.32, padY: 0.2, radius: 0.3, alpha: 0.72 },
  /** Below the last baseline: descenders and the plate's lower edge stay in the zone. */
  foot: 0.35,
} as const;

export interface RoundBox { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly r: number }
export type PlacedWord = CaptionCue & { readonly x: number; readonly width: number; readonly baseline: number };
export interface PlacedGroup {
  readonly startMs: number;
  readonly endMs: number;
  /** Type size, px: the frame's caption size, or less when one word would not fit. */
  readonly size: number;
  readonly words: ReadonlyArray<PlacedWord>;
  /** `pill`: one per word, in order. */
  readonly pills: ReadonlyArray<RoundBox>;
  readonly plate?: RoundBox;
}
export interface PlacedCaptions { readonly metrics: FontMetrics; readonly groups: ReadonlyArray<PlacedGroup> }

/** The Devanagari face at the caption's weight: what draws a Hindi word (ADR 0032). */
export const devanagariMetrics = (kit: BrandKit): FontMetrics => fontMetrics(join(FONTS_DIR, devanagariFile(kit.fonts.caption.weight)));
/**
 * The caption face, measuring a character it lacks with the Devanagari face that will draw it.
 * ponytail: a word's width is its advances summed; Devanagari conjuncts shape a little
 * narrower, so a Hindi word's gap reads slightly wide. Shape with HarfBuzz if that shows.
 */
export const captionMetrics = (kit: BrandKit): FontMetrics => {
  const latin = fontMetrics(join(FONTS_DIR, fontFile(kit.fonts.caption)));
  const deva = devanagariMetrics(kit);
  return { ...latin, advance: (ch) => (!latin.has(ch) && deva.has(ch) ? deva.advance(ch) : latin.advance(ch)) };
};

export function placeCaptions(
  cues: ReadonlyArray<CaptionCue>, canvas: { width: number; height: number }, zone: Zone, kit: BrandKit, preset: CaptionPreset,
): PlacedCaptions {
  const m = captionMetrics(kit);
  const base = captionPx(canvas);
  const grow = (w: number): number => (preset === "pop" ? ((PRESET.popScale - 1) / 2) * w : 0);
  const edge = (w: number): number => (preset === "pill" ? PRESET.padX : preset === "plate" ? PRESET.plate.padX : grow(w));
  const gap = (a: number, b: number): number => (preset === "pill"
    ? 2 * PRESET.padX + 0.08
    : m.advance(" ") + 2 * PRESET.outline[preset] + Math.max(grow(a), grow(b)));
  /** A row's width, em, from its first word's outer edge to its last's. */
  const span = (ws: ReadonlyArray<number>): number =>
    ws.reduce((t, w, i) => t + w + (i > 0 ? gap(ws[i - 1] ?? 0, w) : 0), 0) + edge(ws[0] ?? 0) + edge(ws.at(-1) ?? 0);

  // ponytail: chars per group from the face's mean lowercase advance, for about a row and a
  // half; a group that still wraps past two rows is split below, between rows.
  const mean = textWidth(m, "abcdefghijklmnopqrstuvwxyz") / 26;
  const maxChars = Math.max(12, Math.floor((1.6 * zone.width) / (mean * base)));
  const lines = groupIntoLines(cues, { maxWords: 4, minWords: 2, maxChars });

  // A pill is taller than a row of type: rows of a pill group sit a pill apart, the last one's pill inside the zone.
  const pillBelow = m.descender + PRESET.padY;
  const pitch = preset === "pill" ? Math.max(PRESET.rowPitch, m.ascender + pillBelow + PRESET.padY + 0.04) : PRESET.rowPitch;
  const foot = preset === "pill" ? Math.max(PRESET.foot, pillBelow) : PRESET.foot;

  const groups = lines.flatMap((line): PlacedGroup[] => {
    const ems = line.words.map((w) => textWidth(m, w.text));
    const size = Math.min(base, ...ems.map((w) => zone.width / span([w])));
    const rows: number[][] = [];
    for (const [i, w] of ems.entries()) {
      const row = rows.at(-1);
      if (row !== undefined && span([...row.map((k) => ems[k] ?? 0), w]) * size <= zone.width) row.push(i);
      else rows.push([i]);
    }
    const chunks = Array.from({ length: Math.ceil(rows.length / 2) }, (_, c) => rows.slice(c * 2, c * 2 + 2));
    return chunks.map((chunk, c) => {
      const first = line.words[chunk[0]?.[0] ?? 0];
      const next = line.words[chunks[c + 1]?.[0]?.[0] ?? -1];
      return place(chunk, line.words, ems, size, first?.startMs ?? line.startMs, next?.startMs ?? line.endMs);
    });
  });

  function place(rows: number[][], cues: ReadonlyArray<CaptionCue>, ems: number[], size: number, startMs: number, endMs: number): PlacedGroup {
    const lastBaseline = zone.y + zone.height - foot * size;
    const words: PlacedWord[] = [];
    for (const [r, row] of rows.entries()) {
      const widths = row.map((k) => ems[k] ?? 0);
      const baseline = lastBaseline - (rows.length - 1 - r) * pitch * size;
      let x = zone.x + (zone.width - span(widths) * size) / 2 + edge(widths[0] ?? 0) * size;
      for (const [n, k] of row.entries()) {
        if (n > 0) x += gap(widths[n - 1] ?? 0, widths[n] ?? 0) * size;
        const cue = cues[k];
        if (cue !== undefined) words.push({ ...cue, x, width: (ems[k] ?? 0) * size, baseline });
        x += (ems[k] ?? 0) * size;
      }
    }
    const cap = m.capHeight * size;
    const pills = preset !== "pill" ? [] : words.map((w): RoundBox => {
      const h = (m.ascender + m.descender + 2 * PRESET.padY) * size;
      return { x: w.x - PRESET.padX * size, y: w.baseline - (m.ascender + PRESET.padY) * size, w: w.width + 2 * PRESET.padX * size, h, r: PRESET.radius * h };
    });
    const p = PRESET.plate;
    const plate = preset !== "plate" ? undefined : (() => {
      const x0 = Math.min(...words.map((w) => w.x)) - p.padX * size;
      const x1 = Math.max(...words.map((w) => w.x + w.width)) + p.padX * size;
      const y0 = (words[0]?.baseline ?? 0) - cap - p.padY * size;
      const y1 = lastBaseline + (0.12 + p.padY) * size;
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, r: p.radius * size };
    })();
    return { startMs, endMs, size, words, pills, ...(plate === undefined ? {} : { plate }) };
  }
  return { metrics: m, groups };
}

/** Each word's turn: from its start until the next word's (no blink between two), the last until its group ends. */
export const turnEndMs = (g: PlacedGroup, j: number): number => g.words[j + 1]?.startMs ?? g.endMs;
