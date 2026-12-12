import type { CaptionCue } from "@core/timeline.ts";
import type { BrandKit } from "@shared/brand.ts";
import { groupIntoLines as groupCaptionLines, PILL_LINES } from "@shared/composition/caption-lines.ts";
import { captionPx, captionZone } from "@shared/composition/caption-zone.ts";

/**
 * Advanced SubStation Alpha. ffmpeg burns this in directly, which is why the long-form
 * body needs no browser renderer at all (see the Deferred table in 06-build-order).
 */
export interface AssStyle {
  readonly fontName: string;
  readonly fontSize: number;
  readonly marginV: number;
  readonly playResX: number;
  readonly playResY: number;
}

export const DEFAULT_ASS_STYLE: AssStyle = {
  fontName: "Helvetica",
  fontSize: 64,
  marginV: 120,
  playResX: 1920,
  playResY: 1080,
};

/** How captions are presented. Plain is one cue at a time; karaoke lights each word. */
export type CaptionMode = "plain" | "karaoke";

export interface Line {
  readonly words: ReadonlyArray<CaptionCue>;
  readonly startMs: number;
  readonly endMs: number;
}

export interface LineOptions {
  /** Break before a line grows past what fits on screen. */
  readonly maxChars: number;
  /** A silence this long reads as a new sentence. */
  readonly maxGapMs: number;
}

/**
 * Gather word cues into lines.
 *
 * Karaoke needs a LINE on screen with the current word lit — one word alone gives
 * the reader nothing to read ahead to, which is the whole point of captions.
 */
export function groupIntoLines(
  cues: ReadonlyArray<CaptionCue>,
  opts: LineOptions,
): Line[] {
  const lines: Line[] = [];
  let current: CaptionCue[] = [];

  const flush = (): void => {
    if (current.length === 0) return;
    lines.push({
      words: current,
      startMs: current[0]!.startMs,
      endMs: current[current.length - 1]!.endMs,
    });
    current = [];
  };

  for (const cue of cues) {
    const previous = current[current.length - 1];
    const gap = previous === undefined ? 0 : cue.startMs - previous.endMs;
    const width = [...current, cue].map((c) => c.text).join(" ").length;
    if (previous !== undefined && (gap > opts.maxGapMs || width > opts.maxChars)) flush();
    current.push(cue);
  }
  flush();
  return lines;
}

/** ASS counts karaoke durations in CENTIseconds. */
const centis = (ms: number): number => Math.max(1, Math.round(ms / 10));

const DEFAULT_LINES: LineOptions = { maxChars: 42, maxGapMs: 400 };

export function buildAss(
  cues: ReadonlyArray<CaptionCue>,
  style: AssStyle = DEFAULT_ASS_STYLE,
  mode: CaptionMode = "plain",
): string {
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${style.playResX}`,
    `PlayResY: ${style.playResY}`,
    "WrapStyle: 2",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour," +
      " Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Narration,${style.fontName},${style.fontSize},&H00FFFFFF,&H00000000,&H64000000,` +
      `-1,0,1,3,1,2,80,80,${style.marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = mode === "karaoke"
    ? groupIntoLines(cues, DEFAULT_LINES).map((line) => {
        // \k<centis> before each word: libass lights it for that long, so the
        // highlight tracks the voice Whisper already timed.
        const text = line.words
          .map((w) => `{\\k${centis(w.endMs - w.startMs)}}${escapeAss(w.text)}`)
          .join(" ");
        return `Dialogue: 0,${assTime(line.startMs)},${assTime(line.endMs)},Narration,,0,0,0,,${text}`;
      })
    : cues.map(
        (c) => `Dialogue: 0,${assTime(c.startMs)},${assTime(c.endMs)},Narration,,0,0,0,,${escapeAss(c.text)}`,
      );

  return [...header, ...events, ""].join("\n");
}

/** ASS wants H:MM:SS.cc — centiseconds, and the hour is not zero-padded. */
export function assTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const cs = Math.floor((total % 1000) / 10);
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60_000) % 60;
  const h = Math.floor(total / 3_600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${h}:${pad(m)}:${pad(s)}.${pad(cs)}`;
}

function escapeAss(text: string): string {
  // Newlines become hard breaks; braces would otherwise open an override block.
  return text.replace(/\\/gu, "\\\\").replace(/\{/gu, "\\{").replace(/\}/gu, "\\}").replace(/\r?\n/gu, "\\N");
}

/** `#rrggbb` as ASS `&HAABBGGRR`, opaque. */
const assColour = (hex: string): string => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

/**
 * Pill captions burned by ffmpeg — the same look the browser draws (caption-lines.ts):
 * groups of at most four words in the kit's caption face, white with a black outline;
 * the word being spoken on a box of the kit's highlight, from its start to the next
 * word's. Placed in `captionZone`, so a Short's bottom quarter and button rail stay clear.
 *
 * Layer 0 is the whole line, outlined. Layer 1 repeats it with every word transparent
 * but the spoken one, in a `BorderStyle 3` style whose box is the highlight: libass
 * lays both out identically, so the box lands on that word.
 */
export function pillAss(cues: ReadonlyArray<CaptionCue>, canvas: { width: number; height: number }, kit: BrandKit): string {
  const { width: W, height: H } = canvas;
  const zone = captionZone(canvas, "bottom", []);
  const size = captionPx(canvas);
  const face = kit.fonts.caption;
  const hi = assColour(kit.colours.highlight);
  const pad = Math.round(size * 0.14);
  // The highlight box reaches `pad` below the glyphs; it, too, stays inside the zone.
  const margins = `${Math.round(zone.x)},${Math.round(W - zone.x - zone.width)},${Math.round(H - zone.y - zone.height) + pad}`;
  const header = [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "WrapStyle: 0", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour," +
      " Bold, Italic, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Line,${face.family},${size},&H00FFFFFF,&H00000000,&H00000000,-1,0,1,${Math.max(2, Math.round(size * 0.08))},0,2,${margins},1`,
    `Style: Pill,${face.family},${size},&H00FFFFFF,${hi},${hi},-1,0,3,${pad},0,2,${margins},1`,
    "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events = groupCaptionLines(cues, PILL_LINES).flatMap((line) => [
    `Dialogue: 0,${assTime(line.startMs)},${assTime(line.endMs)},Line,,0,0,0,,${line.words.map((w) => escapeAss(w.text)).join(" ")}`,
    ...line.words.map((w, j) => {
      const text = line.words.map((x, k) => `{\\alpha&H${k === j ? "00" : "FF"}&}${escapeAss(x.text)}`).join(" ");
      return `Dialogue: 1,${assTime(w.startMs)},${assTime(line.words[j + 1]?.startMs ?? line.endMs)},Pill,,0,0,0,,${text}`;
    }),
  ]);
  return [...header, ...events, ""].join("\n");
}
