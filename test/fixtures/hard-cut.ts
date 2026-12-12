import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOrThrow } from "@core/sidecar.ts";
import { resolveFfmpeg } from "@shared/ffmpeg-bin.ts";

/** A 2 s clip at 30 fps: a test pattern, then a hard cut at 1000 ms to a moving red field. */
export async function hardCutClip(): Promise<string> {
  const path = join(mkdtempSync(join(tmpdir(), "cut-")), "cut.mp4");
  const { path: ffmpeg } = await resolveFfmpeg();
  await runOrThrow(ffmpeg, ["-v", "error",
    "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30:duration=1",
    "-f", "lavfi", "-i", "color=c=red:size=320x240:rate=30:duration=1,noise=alls=40:allf=t",
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-pix_fmt", "yuv420p", path]);
  return path;
}

/** One unit through a shots provider, the way the pipeline would call it. */
export const cutUnit = (clipPath: string) => [{ unitId: "shots-0000", inputHash: "h", seed: 0, input: { clipPath, durationMs: 2000 } }];
export const cutCtx = { signal: undefined, report: () => undefined, artifactPath: () => "/dev/null" } as never;
