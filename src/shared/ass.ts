import type { CaptionCue } from "@core/timeline.ts";
import { DEVANAGARI } from "@shared/brand.ts";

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
          .map((w) => `{\\k${centis(w.endMs - w.startMs)}}${inFace(escapeAss(w.text))}`)
          .join(" ");
        return `Dialogue: 0,${assTime(line.startMs)},${assTime(line.endMs)},Narration,,0,0,0,,${text}`;
      })
    : cues.map(
        (c) => `Dialogue: 0,${assTime(c.startMs)},${assTime(c.endMs)},Narration,,0,0,0,,${inFace(escapeAss(c.text))}`,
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

/** Devanagari runs drawn in Noto (ADR 0032); libass would otherwise pick a system face. */
const inFace = (text: string): string =>
  text.replace(/\p{Script=Devanagari}+(?:\s+\p{Script=Devanagari}+)*/gu, (run) => `{\\fn${DEVANAGARI.family}}${run}{\\fn}`);

export function escapeAss(text: string): string {
  // Newlines become hard breaks; braces would otherwise open an override block.
  return text.replace(/\\/gu, "\\\\").replace(/\{/gu, "\\{").replace(/\}/gu, "\\}").replace(/\r?\n/gu, "\\N");
}
