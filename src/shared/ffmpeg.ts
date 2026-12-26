import type { TimelineV1 as Timeline } from "@core/timeline.ts";
import { LOUDNESS } from "@shared/audio-graph.ts";
import { mixdown } from "@shared/duck.ts";

/**
 * Builds the ffmpeg invocation for a Timeline: Ken Burns over stills, concatenated,
 * with burned ASS captions and mixed narration. Pure — it returns argv and never spawns,
 * because only `core/sidecar.ts` may spawn.
 */
export interface RenderArgsOptions {
  readonly timeline: Timeline;
  /** assetId -> absolute path. Resolved by the caller from the timeline's asset map. */
  readonly assetPaths: ReadonlyMap<string, string>;
  readonly assPath: string | undefined;
  /** Where libass looks for the captions' faces first (the vendored OFL fonts). */
  readonly fontsDir?: string;
  readonly outPath: string;
  readonly crf?: number;
  readonly preset?: string;
  /**
   * How a source image meets a canvas of a different shape.
   *
   * `cover` crops to fill — right for generated images already made at canvas size,
   * wrong for a supplied portrait, which it beheads. `contain` letterboxes. `blur`
   * fits the image and fills the margins with a blurred enlargement of itself, which
   * is what vertical shorts normally look like.
   */
  readonly fit?: "cover" | "contain" | "blur";
}

interface FlatShot {
  readonly assetId: string;
  readonly durationMs: number;
  readonly from: { x: number; y: number; w: number; h: number };
  readonly to: { x: number; y: number; w: number; h: number };
}

export function buildRenderArgs(opts: RenderArgsOptions): string[] {
  const { timeline, assetPaths, outPath } = opts;
  const { width, height, fps } = timeline.canvas;

  const shots: FlatShot[] = timeline.segments
    .flatMap((seg) => [...seg.shots].sort((a, b) => a.startMs - b.startMs))
    .map((s) => ({ assetId: s.assetId, durationMs: s.durationMs, from: s.from, to: s.to }));

  if (shots.length === 0) throw new Error("buildRenderArgs: timeline has no shots");

  const args: string[] = ["-y", "-hide_banner", "-nostdin"];
  const filters: string[] = [];

  shots.forEach((shot, i) => {
    // ONE input frame per shot, deliberately. zoompan's `d` is output frames PER INPUT
    // FRAME, so `-loop 1 -t 1` would feed it fps frames and multiply the shot length by
    // fps. Reading the still once makes `d` the single source of the shot's duration.
    args.push("-i", resolve(assetPaths, shot.assetId));
    filters.push(zoompanChain(i, shot, width, height, fps, opts.fit ?? "cover"));
  });

  timeline.audio.forEach((track) => {
    args.push("-i", resolve(assetPaths, track.assetId));
  });

  const vLabels = shots.map((_, i) => `[v${i}]`).join("");
  filters.push(`${vLabels}concat=n=${shots.length}:v=1:a=0[vcat]`);

  const lastVideo = opts.assPath === undefined ? "vcat" : "vout";
  if (opts.assPath !== undefined) {
    const fonts = opts.fontsDir === undefined ? "" : `:fontsdir=${quoteFilterArg(opts.fontsDir)}`;
    filters.push(`[vcat]subtitles=filename=${quoteFilterArg(opts.assPath)}${fonts}[vout]`);
  }

  const audioLabel = buildAudioFilters(timeline, shots.length, filters);

  args.push("-filter_complex", filters.join(";"));
  args.push("-map", `[${lastVideo}]`);
  if (audioLabel !== undefined) args.push("-map", `[${audioLabel}]`, "-c:a", "aac", "-b:a", "160k");

  args.push(
    "-c:v", "libx264",
    "-preset", opts.preset ?? "medium",
    "-crf", String(opts.crf ?? 18),
    "-pix_fmt", "yuv420p",
    "-movflags", "+faststart",
    "-r", String(fps),
    outPath,
  );
  return args;
}

/** Pre-scale before zoompan: it samples at integer steps, and a bigger source hides the jitter. */
function zoompanChain(
  i: number, shot: FlatShot, width: number, height: number, fps: number,
  fit: "cover" | "contain" | "blur",
): string {
  const frames = Math.max(1, Math.round((shot.durationMs / 1000) * fps));
  const sw = width * 2;
  const sh = height * 2;
  const p = frames <= 1 ? "0" : `(on/${frames - 1})`;

  const z0 = 1 / shot.from.w;
  const z1 = 1 / shot.to.w;
  const z = `${num(z0)}+(${num(z1 - z0)})*${p}`;
  const x = `(${num(shot.from.x)}+(${num(shot.to.x - shot.from.x)})*${p})*iw`;
  const y = `(${num(shot.from.y)}+(${num(shot.to.y - shot.from.y)})*${p})*ih`;

  const pan = `zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${width}x${height}:fps=${fps}`;

  if (fit === "cover") {
    return (
      `[${i}:v]scale=${sw}:${sh}:force_original_aspect_ratio=increase,` +
      `crop=${sw}:${sh},setsar=1,${pan}[v${i}]`
    );
  }
  if (fit === "contain") {
    return (
      `[${i}:v]scale=${sw}:${sh}:force_original_aspect_ratio=decrease,` +
      `pad=${sw}:${sh}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,${pan}[v${i}]`
    );
  }
  // blur: the whole image is visible, and the margins are a blurred enlargement of it
  // rather than black bars — the usual look for a vertical cut from landscape source.
  return (
    `[${i}:v]split=2[bg${i}][fg${i}];` +
    `[bg${i}]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},` +
    `boxblur=luma_radius=24:luma_power=2,setsar=1[bgb${i}];` +
    `[fg${i}]scale=${sw}:${sh}:force_original_aspect_ratio=decrease,setsar=1[fgs${i}];` +
    `[bgb${i}][fgs${i}]overlay=(W-w)/2:(H-h)/2,${pan}[v${i}]`
  );
}

function buildAudioFilters(timeline: Timeline, inputOffset: number, filters: string[]): string | undefined {
  if (timeline.audio.length === 0) return undefined;

  const labels = timeline.audio.map((track, i) => {
    const idx = inputOffset + i;
    const gain = track.gainDb === 0 ? "" : `,volume=${num(track.gainDb)}dB`;
    const delay = track.startMs === 0 ? "" : `,adelay=${track.startMs}:all=1`;
    filters.push(`[${idx}:a]aresample=48000${delay}${gain}[a${i}]`);
    return `[a${i}]`;
  });

  filters.push(`${mixdown(timeline.audio, labels)},${LOUDNESS}[amix]`);
  return "amix";
}

function resolve(paths: ReadonlyMap<string, string>, assetId: string): string {
  const path = paths.get(assetId);
  if (path === undefined) throw new Error(`buildRenderArgs: no path for asset ${assetId}`);
  return path;
}

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(6));

/**
 * Quote a filter argument. Unquoted, the parser swallows everything up to the next
 * separator — including the `[vout]` label — and reports a filterchain syntax error.
 * Inside single quotes only a quote itself needs breaking out.
 */
function quoteFilterArg(value: string): string {
  return `'${value.replace(/'/gu, "'\\\\''")}'`;
}
