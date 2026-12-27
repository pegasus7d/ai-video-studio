import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import type { Format } from "@core/config/profile.schema.ts";
import { probeFile } from "@shared/video-probe.ts";

/** What `api/upload-kinds.ts` accepts as video; `ingest` lists its clips through `clipNames` (ADR 0023). */
const VIDEO = new Set([".mp4", ".mov", ".m4v", ".webm"]);

/** One file name a line: the order a chat's clips were attached or named in. Absent, name order. */
export const ORDER_FILE = "order.txt";

/** A run's clips in film order; empty when it has no `video/` folder. */
export async function clipNames(dir: string): Promise<string[]> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => VIDEO.has(extname(n).toLowerCase())).sort();
  const order = (await readFile(join(dir, ORDER_FILE), "utf8").catch(() => "")).split("\n").filter((n) => names.includes(n));
  return [...new Set([...order, ...names])];
}

export function formatForClip(size: { width: number; height: number }): "long" | "short" {
  return size.height > size.width ? "short" : "long";
}

/**
 * The format a run gets when nobody named one (owner, S14 V4): a footage film follows
 * its first clip's shape as seen — portrait makes a `short`, anything else a `long` —
 * so a 16:9 clip is not boxed into a 9:16 canvas. An asked-for format always wins;
 * `auto` is "nobody asked" said out loud (the chat sends it).
 */
export async function defaultFormat(fixtureDir: string, asked: string | undefined, fallback: string): Promise<string> {
  if (asked !== undefined && asked !== "auto") return asked;
  const dir = join(fixtureDir, "video");
  const [first] = await clipNames(dir);
  return first === undefined ? fallback : formatForClip(await probeFile(join(dir, first)));
}

/**
 * The format at its clips' own frame rate, when they all have one steady rate the canvas can keep.
 * Anything else has frames invented between the real ones (`stepFilter`, ADR 0040), which costs
 * minutes and shows. 29.97 counts as 30, as it does there.
 */
export async function atClipRate(format: Format, fixtureDir: string): Promise<Format> {
  const dir = join(fixtureDir, "video");
  const clips = await Promise.all((await clipNames(dir)).map((n) => probeFile(join(dir, n))));
  const [fps, ...others] = new Set(clips.map((c) => (c.vfr ? 0 : Math.round(c.fps))));
  if (fps === undefined || others.length > 0 || fps < 23 || fps > format.canvas.fps) return format;
  return { ...format, canvas: { ...format.canvas, fps } };
}
