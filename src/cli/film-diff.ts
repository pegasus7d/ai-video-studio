import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";
import { parseFlags } from "@cli/flags.ts";

/**
 * `avs diff <a.mp4> <b.mp4> [--threshold 0.98] [--json]` (plan 07 §4.4).
 *
 * Two renders, frame by frame: `framemd5` says which frames are the same bytes once
 * decoded, ffmpeg's `ssim` says how far apart the rest are, and the frames below the
 * line are grouped into cells with their times — "one changed caption" reads as one
 * cell at 1.0–1.5 s, not as fifteen numbers. It scores the `footage` corpus and is the
 * instrument for every renderer change after it. (`avs diff-prompts` is unrelated.)
 * ponytail: files only, same size only; run ids and a scale-to-match when a caller needs them.
 */
export interface Cell { readonly fromMs: number; readonly toMs: number; readonly frames: number; readonly minSsim: number }
export interface FilmDiff {
  readonly frames: readonly [number, number];
  /** Frames whose decoded bytes are equal, over the shorter film. */
  readonly identical: number;
  readonly meanSsim: number;
  readonly cells: ReadonlyArray<Cell>;
}

/** The `All:` value of each line of ffmpeg's ssim stats file. */
export const readSsim = (stats: string): number[] =>
  [...stats.matchAll(/All:([\d.]+)/gu)].map((m) => Number(m[1]));

export function badCells(ssim: ReadonlyArray<number>, fps: number, threshold: number): Cell[] {
  const cells: Cell[] = [];
  let start = -1;
  ssim.forEach((v, i) => {
    const bad = v < threshold;
    if (bad && start < 0) start = i;
    const next = ssim[i + 1];
    if (start >= 0 && (next === undefined || next >= threshold)) {
      const run = ssim.slice(start, i + 1);
      cells.push({ fromMs: Math.round((start * 1000) / fps), toMs: Math.round(((i + 1) * 1000) / fps),
        frames: run.length, minSsim: Math.min(...run) });
      start = -1;
    }
  });
  return cells;
}

const md5s = (out: string): string[] =>
  out.split("\n").filter((l) => l !== "" && !l.startsWith("#")).map((l) => l.split(",").at(-1)?.trim() ?? "");

export async function filmDiff(a: string, b: string, threshold = 0.98): Promise<FilmDiff & { fps: number }> {
  const { path: ffmpeg } = await resolveFfmpeg();
  const hashes = async (f: string) =>
    md5s((await runOrThrow(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", f, "-map", "0:v:0", "-f", "framemd5", "-"])).stdout);
  const [ha, hb] = [await hashes(a), await hashes(b)];
  const stats = (await runOrThrow(ffmpeg, ["-hide_banner", "-loglevel", "error", "-i", a, "-i", b,
    "-lavfi", "[0:v][1:v]ssim=stats_file=-", "-f", "null", "-"])).stdout;
  const ssim = readSsim(stats);
  const probe = await runOrThrow(ffmpeg.replace(/ffmpeg$/u, "ffprobe"), ["-v", "error", "-select_streams", "v:0",
    "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", a]);
  const [num, den] = probe.stdout.trim().split("/").map(Number);
  const fps = (num ?? 30) / (den ?? 1);
  return {
    frames: [ha.length, hb.length], fps,
    identical: ha.filter((h, i) => h === hb[i]).length,
    meanSsim: ssim.length === 0 ? 0 : ssim.reduce((s, v) => s + v, 0) / ssim.length,
    cells: badCells(ssim, fps, threshold),
  };
}

export async function filmDiffCommand(tail: ReadonlyArray<string>): Promise<number> {
  const [a, b] = tail.filter((x, i) => !x.startsWith("--") && tail[i - 1] !== "--threshold");
  const flags = parseFlags([...tail]);
  if (a === undefined || b === undefined) {
    process.stderr.write("usage: avs diff <a.mp4> <b.mp4> [--threshold 0.98] [--json]\n");
    return 2;
  }
  const threshold = Number(flags["threshold"] ?? 0.98);
  const d = await filmDiff(a, b, threshold);
  if (flags["json"] !== undefined) { process.stdout.write(`${JSON.stringify(d, null, 2)}\n`); return 0; }
  const s = (ms: number) => (ms / 1000).toFixed(3);
  process.stdout.write(`frames ${d.frames[0]} / ${d.frames[1]}${d.frames[0] === d.frames[1] ? "" : "  (lengths differ)"}\n` +
    `identical ${d.identical}/${Math.min(...d.frames)} · mean SSIM ${d.meanSsim.toFixed(4)}\n` +
    `${d.cells.length} cell(s) below ${threshold}\n` +
    d.cells.map((c) => `  ${s(c.fromMs)}–${s(c.toMs)} s  ${c.frames} frame(s)  min SSIM ${c.minSsim.toFixed(3)}\n`).join(""));
  return 0;
}
