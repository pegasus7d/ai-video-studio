import type { Piece, Window } from "@shared/shorts/reframe.ts";
import { uprightWidth } from "@shared/shorts/reframe.ts";
import { TO_BT709, videoArgs } from "@shared/encode.ts";

/** ffmpeg's arguments for a Short (ADR 0057). Pure; the recipe is the one Episode 1's Shorts were cut with by hand. */
export const FPS = 30, OUT = { width: 1080, height: 1920 } as const;
/** How long the end card is on, and how it comes in. */
export const CARD_S = 2.3, FADE_S = 0.3;
const s = (frames: number): string => (frames / FPS).toFixed(5);
export interface Framed extends Piece { readonly window: Window }
export const framesOf = (p: ReadonlyArray<Piece>): number => p.reduce((n, x) => n + x.to - x.from, 0);

/** Stretches with no jump between them: the sound is cut only where the film jumps. */
export const stretches = (pieces: ReadonlyArray<Piece>): Piece[] => pieces.reduce<Piece[]>((out, p) => {
  const last = out.at(-1);
  return last?.to === p.from ? [...out.slice(0, -1), { from: last.from, to: p.to }] : [...out, { from: p.from, to: p.to }];
}, []);

export function soundArgs(film: string, pieces: ReadonlyArray<Piece>, to: string): string[] {
  const runs = stretches(pieces);
  // Trimmed in the graph and not at the input, which overran where the film itself was joined.
  const graph = runs.map((r, i) => {
    const d = (r.to - r.from) / FPS, out = i === runs.length - 1 ? 0.15 : 0.03;
    return `[${i}:a]atrim=duration=${d.toFixed(5)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st=${(d - out).toFixed(4)}:d=${out}[a${i}]`;
  });
  return ["-v", "error", "-y", "-nostdin", ...runs.flatMap((r) => ["-ss", s(r.from), "-i", film]),
    "-filter_complex", `${graph.join(";")};${runs.map((_r, i) => `[a${i}]`).join("")}concat=n=${runs.length}:v=0:a=1[a]`, "-map", "[a]", "-ar", "48000", to];
}

const LOUD = "loudnorm=I=-14:TP=-2:LRA=11";
export const hearArgs = (wav: string): string[] => ["-hide_banner", "-nostats", "-nostdin", "-i", wav, "-af", `${LOUD}:print_format=json`, "-f", "null", "-"];
export function levelArgs(wav: string, stderr: string, to: string): string[] {
  const m = JSON.parse(stderr.slice(stderr.lastIndexOf("{"), stderr.lastIndexOf("}") + 1)) as Record<string, string>;
  // A silent piece measures -inf, which loudnorm will not take back: it is left as it is.
  const known = [m["input_i"], m["input_tp"], m["input_lra"], m["input_thresh"], m["target_offset"]].every((v) => Number.isFinite(Number(v)));
  return ["-v", "error", "-y", "-nostdin", "-i", wav, ...(known ? ["-af", `${LOUD}:measured_I=${m["input_i"]}:measured_TP=${m["input_tp"]}:measured_LRA=${m["input_lra"]}:measured_thresh=${m["input_thresh"]}:offset=${m["target_offset"]}:linear=true`] : []), "-ar", "48000", to];
}

/** One shot through its window; over a blurred, darker copy of itself when the window is wider than the frame. */
function shot(i: number, p: Framed, src: { width: number; height: number }): string {
  const { width: w, x0, x1 } = p.window, frames = p.to - p.from;
  const x = `max(0,min(${src.width - w},${x0 - w / 2}+(${x1 - x0})*t/${s(frames)}))`;
  const cut = `[${i}:v]fps=${FPS},trim=end_frame=${frames},setpts=PTS-STARTPTS`, crop = `crop=${w}:${src.height}:'${x}':0`;
  if (w <= uprightWidth(src.height)) return `${cut},${crop},scale=${OUT.width}:${OUT.height}:flags=lanczos,setsar=1[v${i}]`;
  return `${cut},split[p${i}][q${i}];[p${i}]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=6:2,scale=${OUT.width}:${OUT.height},eq=brightness=-0.16:saturation=0.85[bg${i}];`
    + `[q${i}]${crop},scale=${OUT.width}:-2:flags=lanczos[fg${i}];[bg${i}][fg${i}]overlay=0:(H-h)/2,setsar=1[v${i}]`;
}

export function pictureArgs(o: { film: string; src: { width: number; height: number }; pieces: ReadonlyArray<Framed>; top: string; end: string; wav: string; to: string }): string[] {
  const k = o.pieces.length, frames = framesOf(o.pieces), total = s(frames);
  // A very short one has its card from the start.
  const card = Math.max(FADE_S, frames / FPS - CARD_S);
  const still = (png: string): string[] => ["-loop", "1", "-framerate", String(FPS), "-t", total, "-i", png];
  return ["-v", "error", "-y", "-nostdin",
    // Half a frame early, so that the seek lands on the frame and not the one after. No reinit: where a film's colour tags
    // change, ffmpeg would build the graph again and start every frame count over.
    ...o.pieces.flatMap((p) => ["-reinit_filter", "0", "-ss", Math.max(0, (p.from - 0.5) / FPS).toFixed(5), "-i", o.film]),
    ...still(o.top), ...still(o.end), "-i", o.wav,
    "-filter_complex", [...o.pieces.map((p, i) => shot(i, p, o.src)),
      `${o.pieces.map((_p, i) => `[v${i}]`).join("")}concat=n=${k}:v=1:a=0[film]`,
      `[${k}:v]format=rgba,fade=t=out:st=${(card - FADE_S).toFixed(3)}:d=${FADE_S}:alpha=1[top]`,
      `[${k + 1}:v]format=rgba,fade=t=in:st=${card.toFixed(3)}:d=${FADE_S}:alpha=1[end]`,
      `[film][top]overlay=shortest=1[named];[named][end]overlay=shortest=1,scale=${TO_BT709}[out]`].join(";"),
    "-map", "[out]", "-map", `${k + 2}:a`, "-c:a", "aac", "-b:a", "192k", "-ar", "48000", ...videoArgs({ crf: 18, preset: "medium", fps: FPS }), "-t", total, o.to];
}
