import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * What the rendered file actually is.
 *
 * Everything else in this project measures the Timeline — the plan. Nothing had ever
 * opened the MP4, and the two can disagree: `film_silent` asks whether the IR carries
 * a music track, and a mock render answered yes while the file was thirty-seven
 * seconds of silence, because the provider writes `silentWav`.
 *
 * The parsing is pure and separately tested, so the logic that decides "this film has
 * no sound" is not hidden behind a binary that may or may not be installed.
 */
export interface VideoProbe {
  readonly durationMs: number;
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly hasAudio: boolean;
  readonly videoCodec?: string;
  readonly audioCodec?: string;
}

export interface Loudness {
  readonly meanDb?: number;
  readonly peakDb?: number;
  /** Below -80 dBFS is digital silence, not quiet. */
  readonly silent: boolean;
}

interface Stream {
  codec_type?: string; codec_name?: string;
  width?: number; height?: number; r_frame_rate?: string;
}

/** `30000/1001` is a frame rate; `"30000/1001"` is a string nobody can compare. */
const rate = (r: string | undefined): number => {
  const [num, den] = (r ?? "0/1").split("/").map(Number);
  return den === undefined || den === 0 ? 0 : (num ?? 0) / den;
};

export function readProbe(json: string): VideoProbe {
  const d = JSON.parse(json) as { format?: { duration?: string }; streams?: Stream[] };
  const streams = d.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  if (video === undefined || d.format?.duration === undefined) {
    throw new Error("not ffprobe output: no video stream or no duration");
  }
  return {
    durationMs: Math.round(Number(d.format.duration) * 1000),
    width: video.width ?? 0,
    height: video.height ?? 0,
    fps: rate(video.r_frame_rate),
    hasAudio: audio !== undefined,
    ...(video.codec_name === undefined ? {} : { videoCodec: video.codec_name }),
    ...(audio?.codec_name === undefined ? {} : { audioCodec: audio.codec_name }),
  };
}

/** `volumedetect` writes to stderr; an absent reading is undefined, never a bold zero. */
export function summarise(stderr: string): Loudness {
  const pick = (key: string): number | undefined => {
    const m = new RegExp(`${key}:\\s*(-?[\\d.]+) dB`, "u").exec(stderr);
    return m?.[1] === undefined ? undefined : Number(m[1]);
  };
  const meanDb = pick("mean_volume");
  const peakDb = pick("max_volume");
  return {
    ...(meanDb === undefined ? {} : { meanDb }),
    ...(peakDb === undefined ? {} : { peakDb }),
    silent: peakDb !== undefined && peakDb <= -80,
  };
}

/** Runs ffprobe. Thin on purpose: everything decidable is decided above. */
export async function probeFile(path: string): Promise<VideoProbe> {
  const bin = await resolveFfmpeg();
  const probe = bin.path.replace(/ffmpeg$/u, "ffprobe");
  const res = await runCommand(probe, [
    "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path,
  ]);
  return readProbe(res.stdout);
}

export async function loudnessOf(path: string): Promise<Loudness> {
  const bin = await resolveFfmpeg();
  const res = await runCommand(bin.path, [
    "-hide_banner", "-i", path, "-af", "volumedetect", "-f", "null", "-",
  ]);
  return summarise(res.stderr);
}
