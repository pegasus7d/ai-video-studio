/**
 * How a finished film is encoded: YouTube's upload spec, stated once for every renderer
 * (support.google.com/youtube/answer/1722171). H.264 4:2:0, BT.709 limited range, AAC
 * stereo at 48 kHz, the index (moov) at the front so processing starts before the upload ends.
 */

/**
 * The last video filter. Tags alone would be a lie: JPEG frames are BT.601 full range and
 * swscale turns RGB into BT.601, which a player reading the BT.709 it assumes shows as
 * (240,50,30) for a (224,32,32) red (measured on both renderers). `setparams` because the
 * encoder takes the tags from the frames: with the output flags alone, transfer and
 * primaries came out "unknown" on ffmpeg 9.1.
 */
export const TO_BT709 = "out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv";

export const AUDIO_ARGS = ["-c:a", "aac", "-b:a", "320k", "-ac", "2"] as const;

export function videoArgs(o: { crf: number; preset: string; fps: number }): string[] {
  return [
    "-c:v", "libx264", "-preset", o.preset, "-crf", String(o.crf), "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", "-r", String(o.fps),
  ];
}

/** ffmpeg's argv for frames piped in as JPEG screenshots, plus the mix. */
export function encodeArgs(o: {
  fps: number; width: number; height: number; crf: number; preset: string; outPath: string;
  audioPaths: ReadonlyArray<string>;
  /** The audio filtergraph ending in `[a]`; its inputs start at 1. */
  mix: string | undefined;
}): string[] {
  // One filtergraph, not -vf alongside -filter_complex: ffmpeg refuses both for one stream.
  const scale = `[0:v]scale=${o.width}:${o.height}:flags=lanczos:${TO_BT709}[v]`;
  return [
    "-y", "-hide_banner", "-nostdin",
    // `-c:v mjpeg` is not optional: a pipe gives ffmpeg nothing to probe, so without it
    // the input has no decoder and the filtergraph has nothing to bind to.
    "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(o.fps), "-i", "-",
    ...o.audioPaths.flatMap((p) => ["-i", p]),
    "-filter_complex", o.mix === undefined ? scale : `${scale};${o.mix}`,
    "-map", "[v]",
    // No -shortest. The video is as long as the timeline; the narration is a set of clips
    // scattered along it. That flag cut the first working render from thirty-seven seconds to seven.
    ...(o.mix === undefined ? [] : ["-map", "[a]", ...AUDIO_ARGS]),
    ...videoArgs(o), o.outPath,
  ];
}
