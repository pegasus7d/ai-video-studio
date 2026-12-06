import type { CaptionCue } from "@core/timeline.ts";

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

export function buildAss(cues: ReadonlyArray<CaptionCue>, style: AssStyle = DEFAULT_ASS_STYLE): string {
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

  const events = cues.map(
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
