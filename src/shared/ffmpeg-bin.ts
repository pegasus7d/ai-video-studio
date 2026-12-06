import { runCommand } from "@core/sidecar.ts";

/**
 * Not every ffmpeg can burn captions. Homebrew's default `ffmpeg` bottle ships without
 * libass (and without libfreetype, so `drawtext` is not a fallback), which makes
 * `subtitles=` fail with "No such filter" deep inside a render. Phase 0 is only done when
 * the file plays WITH burned captions, so this is checked up front, not at minute 39.
 */
export interface FfmpegBin {
  readonly path: string;
  readonly hasLibass: boolean;
  readonly version: string;
}

/** Keg-only Homebrew formula that does carry libass. */
const CANDIDATES = [
  "/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg",
  "/usr/local/opt/ffmpeg-full/bin/ffmpeg",
  "ffmpeg",
] as const;

let cached: FfmpegBin | undefined;

export async function resolveFfmpeg(explicitPath?: string): Promise<FfmpegBin> {
  if (explicitPath === undefined && cached !== undefined) return cached;

  const search = explicitPath !== undefined
    ? [explicitPath]
    : [...(process.env["AVS_FFMPEG"] === undefined ? [] : [process.env["AVS_FFMPEG"]]), ...CANDIDATES];

  const found: FfmpegBin[] = [];
  for (const path of search) {
    const probed = await probe(path);
    if (probed === undefined) continue;
    if (probed.hasLibass) {
      if (explicitPath === undefined) cached = probed;
      return probed;
    }
    found.push(probed);
  }

  const first = found[0];
  if (first === undefined) {
    throw new Error(
      "no ffmpeg found. Install one with libass: `brew install ffmpeg-full`, " +
        "or point AVS_FFMPEG at a build configured with --enable-libass.",
    );
  }
  // Usable for a caption-free render; the render provider decides whether that is enough.
  if (explicitPath === undefined) cached = first;
  return first;
}

async function probe(path: string): Promise<FfmpegBin | undefined> {
  // Spawning a path that does not exist THROWS rather than exiting non-zero. The
  // candidate list deliberately includes paths that are absent on a given machine
  // (/usr/local is Intel-only), so a miss must advance the search, not abort it.
  let res;
  try {
    res = await runCommand(path, ["-hide_banner", "-version"], { timeoutMs: 10_000 });
  } catch {
    return undefined;
  }
  if (res.code !== 0) return undefined;
  const version = res.stdout.split("\n")[0]?.trim() ?? "unknown";
  return { path, version, hasLibass: res.stdout.includes("--enable-libass") };
}

/** Test seam: forget the cached probe. */
export function resetFfmpegCache(): void {
  cached = undefined;
}
