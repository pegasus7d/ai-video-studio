import { existsSync } from "node:fs";
import { z } from "zod";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { createDb } from "@core/db/client.ts";
import { artifactsUsedBy, latestRun } from "@core/manifest.ts";
import { loudnessOf, probeFile } from "@shared/video-probe.ts";

/**
 * The film that was made, as distinct from the film that was planned.
 *
 * ffmpeg as a tool, with one line drawn through it: this READS. A director that
 * could construct an ffmpeg command would produce a video nobody can hash, replay or
 * cache, and the manifest could not say what made it. Reading costs nothing and
 * closes the gap every other measurement here has — `check_film` reads the Timeline,
 * so a film can pass it and still come out silent, cropped or the wrong length.
 */
export default defineTool({
  meta: {
    name: "probe_video",
    mutates: false,
    costs: "ms",
    local: true,
    summary: "What a rendered file actually is: length, size, frame rate and how loud it is.",
  },
  input: z.strictObject({
    run: z.string().optional()
      .describe("A run id; its rendered file is found for you. Omit if giving a path."),
    path: z.string().optional().describe("Path to a rendered video file."),
    loudness: z.boolean().default(true)
      .describe("Also measure the audio; the one reading that catches a silent film."),
  }),
  output: z.strictObject({
    path: z.string(),
    durationMs: z.number(),
    width: z.number(),
    height: z.number(),
    fps: z.number(),
    hasAudio: z.boolean(),
    videoCodec: z.string().optional(),
    audioCodec: z.string().optional(),
    meanDb: z.number().optional(),
    peakDb: z.number().optional(),
    silent: z.boolean().optional(),
  }),
  run: async ({ run, path: given, loudness }, ctx) => {
    // A director should not have to know where a render lives. It knows which film
    // it is looking at, and the manifest knows the rest.
    const path = given ?? renderOf(run, ctx.dbPath ?? MANIFEST);
    if (path === undefined) throw new Error("give a run id or a path");
    if (!existsSync(path)) throw new Error(`no file at ${path}`);
    const probe = await probeFile(path);
    if (!loudness || !probe.hasAudio) {
      return { path, ...probe, ...(probe.hasAudio ? {} : { silent: true }) };
    }
    const heard = await loudnessOf(path);
    return { path, ...probe, ...heard };
  },
});

/** The rendered file of a run, from the manifest rather than from a guess. */
function renderOf(run: string | undefined, dbPath: string): string | undefined {
  const db = createDb(dbPath);
  const runId = run ?? latestRun(db);
  if (runId === undefined) return undefined;
  const render = artifactsUsedBy(db, runId).find((a) => a.stage === "render");
  const out = render?.out as { videoPath?: string } | null;
  return out?.videoPath;
}
