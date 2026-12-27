import { existsSync, readFileSync } from "node:fs";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import type { Opening } from "@core/opening.ts";
import type { RunContext } from "@core/run-context.ts";
import { runOrThrow } from "@core/sidecar.ts";
import { AUDIO_ARGS, TO_BT709, videoArgs } from "@shared/encode.ts";
import { loadSeries, storedRefs } from "@shared/series.ts";
import { probeFile } from "@shared/video-probe.ts";

/** The providers whose `series` is the film's (ADR 0043, 0044). */
const PLANNERS = ["ollama/h3-dialogue", "ollama/h3-shots"];
/** In the film's folder: how many seconds of the story come before the intro, and this episode's title card. */
export const HOOK_FILE = "hook.txt";
export const CARD_FILE = "title-card.mp4";

/**
 * What the film opens with (ADR 0052), or nothing: its series' `intro:`, and from the film's own folder the hook's
 * length and the episode's title card. The clips are kept by content, so a finished run does not change with them.
 */
export async function openingOf(ctx: Pick<RunContext, "paramsFor" | "artifactsDir" | "request">, root = "series"): Promise<Opening | undefined> {
  const id = PLANNERS.map((p) => ctx.paramsFor(p)["series"]).find((s): s is string => typeof s === "string");
  const intro = id === undefined ? undefined : loadSeries(id, root).intro;
  if (intro === undefined) return undefined;
  const dir = ctx.request.fixtureDir;
  const [hook, card] = [join(dir, HOOK_FILE), join(dir, CARD_FILE)];
  let hookMs = 0;
  if (dir !== "" && existsSync(hook)) {
    const seconds = Number(readFileSync(hook, "utf8").trim());
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error(`${hook}: a number of seconds, e.g. 8`);
    hookMs = Math.round(seconds * 1000);
  }
  const [introAt, cardAt] = await storedRefs(dir !== "" && existsSync(card) ? [intro, card] : [intro], ctx.artifactsDir);
  return { intro: introAt!, ...(cardAt === undefined ? {} : { card: cardAt }), hookMs };
}

interface Canvas { readonly width: number; readonly height: number; readonly fps: number }

/** ffmpeg's argv: the story cut at the hook, with the clips between its two parts, all at the story's size and rate. */
export function openingArgs(o: { story: string; clips: ReadonlyArray<{ path: string; ms: number; audio: boolean }>; hookMs: number; storyMs: number; storyAudio: boolean; canvas: Canvas; outPath: string }): string[] {
  const { width: w, height: h, fps } = o.canvas, hook = o.hookMs / 1000;
  // A clip of another shape is shown whole, with black at its sides.
  const fit = `scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p`;
  const sound = "aresample=48000,aformat=channel_layouts=stereo";
  const quiet = (s: number, to: string) => `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${s}${to}`;
  const parts: string[] = [], order: string[] = [];
  const story = (name: string, cut: string, seconds: number) => {
    parts.push(`[0:v]trim=${cut},setpts=PTS-STARTPTS,setsar=1,fps=${fps},format=yuv420p[v${name}]`,
      o.storyAudio ? `[0:a]atrim=${cut},asetpts=PTS-STARTPTS,${sound}[a${name}]` : quiet(seconds, `[a${name}]`));
    order.push(`[v${name}][a${name}]`);
  };
  const clips = () => o.clips.forEach((c, i) => {
    parts.push(`[${i + 1}:v]${fit}[vc${i}]`, c.audio ? `[${i + 1}:a]${sound}[ac${i}]` : quiet(c.ms / 1000, `[ac${i}]`));
    order.push(`[vc${i}][ac${i}]`);
  });
  if (hook > 0) story("hook", `0:${hook}`, hook);
  clips();
  story("rest", `start=${hook}`, o.storyMs / 1000 - hook);
  return [
    "-y", "-hide_banner", "-nostdin", "-i", o.story, ...o.clips.flatMap((c) => ["-i", c.path]),
    "-filter_complex", `${parts.join(";")};${order.join("")}concat=n=${order.length}:v=1:a=1[v0][a];[v0]scale=${TO_BT709}[v]`,
    "-map", "[v]", "-map", "[a]", ...AUDIO_ARGS, ...videoArgs({ crf: 16, preset: "medium", fps }), o.outPath,
  ];
}

/**
 * Joins the opening onto a rendered story, in place: hook → intro → title card → the rest. Returns the milliseconds
 * it added, 0 for a film with none.
 * ponytail: the whole story is encoded a second time (crf 16); join without re-encoding if a long film shows the loss.
 */
export async function addOpening(ffmpeg: string, storyPath: string, opening: Opening | undefined, canvas: Canvas, signal?: AbortSignal): Promise<number> {
  if (opening === undefined) return 0;
  const story = await probeFile(storyPath);
  if (opening.hookMs >= story.durationMs) throw new Error(`the hook is ${opening.hookMs / 1000} s and the story only ${story.durationMs / 1000} s: shorten ${HOOK_FILE}`);
  const clips = await Promise.all([opening.intro, ...(opening.card === undefined ? [] : [opening.card])].map(async (path) => {
    const p = await probeFile(path);
    return { path, ms: p.durationMs, audio: p.hasAudio };
  }));
  const joined = storyPath.replace(/\.mp4$/u, ".opened.mp4");
  await runOrThrow(ffmpeg, openingArgs({ story: storyPath, clips, hookMs: opening.hookMs, storyMs: story.durationMs, storyAudio: story.hasAudio, canvas, outPath: joined }), signal === undefined ? {} : { signal });
  await rename(joined, storyPath);
  return clips.reduce((t, c) => t + c.ms, 0);
}
