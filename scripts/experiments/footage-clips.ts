import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { runCommand } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/**
 * Corpus `footage` (plan 07 §3.2, slice S6): five clips, each frame painting its own
 * index as a flat colour (red, green, blue = its base-16 digits, in steps of 16, which
 * survives JPEG and h264), with a 1 kHz tone that starts at exactly 1.000 s. So any
 * frame of any render says which source frame it is, and the tone says where the
 * sound is. Synthetic, not phone footage: the five shapes the plan names are made
 * with ffmpeg, so the corpus is reproducible from this file and nothing is committed.
 */
export interface Clip {
  readonly name: string; readonly fps: number; readonly seconds: number; readonly extra: string[];
  /** Appended to the source's filter chain. */
  readonly chain?: string;
}

export const CLIPS: ReadonlyArray<Clip> = [
  { name: "cfr30", fps: 30, seconds: 4, extra: ["-g", "30"] },
  { name: "cfr60", fps: 60, seconds: 4, extra: ["-g", "60"] },
  // Irregular timestamps: every third frame lands 10 ms late.
  { name: "vfr", fps: 30, seconds: 4, chain: ",settb=1/1000,setpts='N/30/TB+if(mod(N,3),0,0.01/TB)'", extra: ["-fps_mode", "vfr", "-enc_time_base", "1/1000"] },
  { name: "rotated", fps: 30, seconds: 4, extra: ["-g", "30"] },
  // One keyframe in ten seconds: the case a player's seek is slowest and most wrong on.
  { name: "sparse", fps: 30, seconds: 10, extra: ["-g", "1000", "-keyint_min", "1000", "-sc_threshold", "0"] },
];

export const indexColour = "geq=r='mod(N,16)*16+8':g='mod(floor(N/16),16)*16+8':b='floor(N/256)*16+8'";

/** The source frame a colour names. Three base-16 digits: two wrapped the 300-frame clip at 256. */
export const frameOf = (r: number, g: number, b: number): number =>
  Math.round((r - 8) / 16) + 16 * Math.round((g - 8) / 16) + 256 * Math.round((b - 8) / 16);

export async function makeClips(dir: string): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  const { path: ffmpeg } = await resolveFfmpeg();
  const out: string[] = [];
  for (const c of CLIPS) {
    const path = join(dir, `${c.name}.mp4`);
    out.push(path);
    if (existsSync(path)) continue;
    const plain = c.name === "rotated" ? join(dir, "rotated-plain.mp4") : path;
    await runCommand(ffmpeg, [
      "-y", "-hide_banner", "-loglevel", "error",
      "-f", "lavfi", "-i", `color=black:s=320x180:r=${c.fps}:d=${c.seconds},format=rgb24,${indexColour}${c.chain ?? ""}`,
      "-f", "lavfi", "-i", `sine=f=1000:d=${c.seconds},volume=enable='lt(t,1)':volume=0`,
      ...c.extra,
      "-c:v", "libx264", "-crf", "12", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", plain,
    ]);
    if (plain !== path) {
      await runCommand(ffmpeg, ["-y", "-hide_banner", "-loglevel", "error", "-display_rotation:v:0", "90", "-i", plain, "-c", "copy", path]);
    }
  }
  return out;
}

/** Presentation time of every frame, in seconds, as the decoder sees it. */
export async function frameTimes(path: string): Promise<number[]> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const res = await runCommand(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), [
    "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=pts_time", "-of", "csv=p=0", path,
  ]);
  return res.stdout.split("\n").filter((l) => l.trim() !== "").map(Number);
}

/** Which source frame is on screen at `t`: the last one whose time has come. */
export function expectedFrame(times: ReadonlyArray<number>, t: number): number {
  let n = 0;
  for (const [i, pts] of times.entries()) if (pts <= t + 1e-6) n = i;
  return n;
}
