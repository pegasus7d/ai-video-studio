import type { Canvas } from "@core/timeline.ts";
import type { Rgb } from "@shared/png.ts";
import { line, ranked, THRESHOLDS, type FilmFinding, type FilmLevel, type FilmRule } from "@shared/film-check/rules.ts";

/**
 * What the page drew, turned into findings. Pure: the browser half (`audit.ts`)
 * measures, this half judges, so every rule here is tested without a Chrome.
 *
 * A fault seen at one sample is `info` — a word arriving, a tween mid-flight. Held
 * across two or more samples it gates, at the rule's own level.
 */
export interface Box { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export interface TextUnit {
  /** The element's id, or its parent's id and its tag (`cue-3 span`). */
  readonly id: string;
  readonly text: string;
  /** Border box united with the glyphs' box, in canvas px. */
  readonly box: Box;
  /** What is visible of the canvas through every `overflow: hidden` ancestor. */
  readonly clip: Box;
  readonly fontPx: number;
  readonly bold: boolean;
  /** Every computed CSS colour its text is drawn in (a lit word and the dimmed rest). */
  readonly colors: ReadonlyArray<string>;
  /** A solid outline every glyph is drawn with (`-webkit-text-stroke`), when there is one. */
  readonly outline?: { readonly color: string; readonly px: number };
  /** Mean colour drawn behind the text with the text hidden; absent if not measured. */
  readonly bg?: Rgb;
}

export interface PixelSample {
  readonly atMs: number;
  /** Some picture element is visible and loaded, or some text is. */
  readonly drawn: boolean;
  readonly units: ReadonlyArray<TextUnit>;
}

/** The rules this source evaluates; every other rule is `not_run` from pixels. */
export const PIXEL_RULES: ReadonlyArray<FilmRule> = [
  "text_clipped", "text_off_frame", "text_overlap", "low_contrast", "text_below_floor", "blank_span",
];

const LEVEL: Partial<Record<FilmRule, FilmLevel>> = {
  text_clipped: "P0", text_off_frame: "P0", blank_span: "P0",
  text_overlap: "P1", low_contrast: "P1", text_below_floor: "P1",
};

/** WCAG 2.x: 4.5:1 for body text, 3:1 for large (≥ 24 px, or ≥ 18.66 px bold). */
export const CONTRAST = { body: 4.5, large: 3 } as const;

const channel = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
/** The public WCAG formula (axe-core's rule is the reference; nothing is copied). */
export const luminance = ({ r, g, b }: Rgb): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export const ratio = (a: number, b: number): number =>
  (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** `rgb(1, 2, 3)` / `rgba(1, 2, 3, 0.5)`, blended over what is behind it. */
export function textOver(color: string, bg: Rgb): Rgb {
  const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/gu) ?? []).map(Number);
  const mix = (fg: number, back: number): number => fg * a + back * (1 - a);
  return { r: mix(r, bg.r), g: mix(g, bg.g), b: mix(b, bg.b) };
}

const area = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

const overflowPx = (box: Box, clip: Box): number => Math.round(Math.max(0,
  clip.x - box.x, box.x + box.width - (clip.x + clip.width),
  clip.y - box.y, box.y + box.height - (clip.y + clip.height)));

interface Hit { rule: FilmRule; atMs: number; element: string; box: Box; measured: Record<string, number>;
  floor: Record<string, number>; problem: string; change: string; count: number }

export function pixelFindings(samples: ReadonlyArray<PixelSample>, canvas: Pick<Canvas, "width" | "height">): FilmFinding[] {
  const hits = new Map<string, Hit>();
  const hit = (h: Omit<Hit, "count">): void => {
    const key = `${h.rule}|${h.element}`;
    const seen = hits.get(key);
    if (seen === undefined) hits.set(key, { ...h, count: 1 });
    else seen.count += 1;
  };
  const minFont = THRESHOLDS.film.typeFloorFraction * Math.min(canvas.width, canvas.height);
  const frame = { x: 0, y: 0, width: canvas.width, height: canvas.height };

  for (const s of samples) {
    const at = s.atMs;
    if (!s.drawn) {
      hit({ rule: "blank_span", atMs: at, element: "frame", box: frame, measured: {}, floor: {},
        problem: "nothing is drawn", change: "check the shot's image loaded" });
    }
    for (const u of s.units) {
      const base = { atMs: at, element: u.id, box: u.box };
      const over = overflowPx(u.box, u.clip);
      if (area(u.box, u.clip) === 0) {
        hit({ ...base, rule: "text_off_frame", measured: {}, floor: {},
          problem: `"${u.text.slice(0, 30)}" is drawn entirely outside the frame`, change: "bring it inside the canvas" });
      } else if (over > 0) {
        hit({ ...base, rule: "text_clipped", measured: { overflowPx: over }, floor: { overflowPx: 0 },
          problem: `"${u.text.slice(0, 30)}" runs ${over}px past the frame`, change: "wrap or shorten the line" });
      }
      if (u.fontPx < minFont) {
        hit({ ...base, rule: "text_below_floor", measured: { fontPx: u.fontPx },
          floor: { fontPx: Math.round(minFont * 10) / 10 },
          problem: `type is ${u.fontPx}px`, change: `set it at ${Math.ceil(minFont)}px or more` });
      }
      const bg = u.bg;
      if (bg !== undefined && u.colors.length > 0) {
        // An outline of a twelfth of the type or more is what each glyph is read against (pill captions).
        const ring = u.outline !== undefined && u.outline.px >= Math.max(2, u.fontPx * 0.08) ? u.outline.color : undefined;
        const back = luminance(ring === undefined ? bg : textOver(ring, bg));
        // The line is read whole, so it is judged by its least legible colour.
        const r = Math.min(...u.colors.map((c) => ratio(luminance(textOver(c, bg)), back)));
        const need = u.fontPx >= 24 || (u.bold && u.fontPx >= 18.66) ? CONTRAST.large : CONTRAST.body;
        if (r < need) {
          const suggest = ratio(1, back) >= ratio(0, back) ? "#ffffff" : "#000000";
          hit({ ...base, rule: "low_contrast", measured: { ratio: Math.round(r * 100) / 100 }, floor: { ratio: need },
            problem: `contrast ${r.toFixed(2)}:1 against what is behind it`, change: `use ${suggest}` });
        }
      }
    }
    for (const [i, a] of s.units.entries()) {
      for (const b of s.units.slice(i + 1)) {
        const shared = area(a.box, b.box);
        if (shared === 0) continue;
        hit({ rule: "text_overlap", atMs: at, element: `${a.id} × ${b.id}`, box: a.box,
          measured: { overlapPx2: Math.round(shared) }, floor: { overlapPx2: 0 },
          problem: `${a.id} and ${b.id} are drawn over each other`, change: "move one, or show them at different times" });
      }
    }
  }

  return ranked([...hits.values()].map((h) => ({
    rule: h.rule, level: h.count >= 2 ? (LEVEL[h.rule] ?? "P1") : "info", atMs: Math.round(h.atMs),
    measured: { ...h.measured, samples: h.count }, floor: h.floor,
    message: line(h.atMs, h.element, h.problem, h.change), element: h.element, box: h.box,
  })));
}
