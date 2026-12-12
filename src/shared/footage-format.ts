import { readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { probeFile } from "@shared/video-probe.ts";

/**
 * The format a run gets when nobody named one (owner, S14 V4): a footage film follows
 * its first clip's shape as seen — portrait makes a `short`, anything else a `long` —
 * so a 16:9 clip is not boxed into a 9:16 canvas. An asked-for format always wins;
 * `auto` is "nobody asked" said out loud (the chat sends it).
 * The folder and extensions are ingest's (ADR 0023); shared code may not import a stage.
 */
const VIDEO = new Set([".mp4", ".mov", ".m4v", ".webm"]);

export function formatForClip(size: { width: number; height: number }): "long" | "short" {
  return size.height > size.width ? "short" : "long";
}

export async function defaultFormat(fixtureDir: string, asked: string | undefined, fallback: string): Promise<string> {
  if (asked !== undefined && asked !== "auto") return asked;
  const dir = join(fixtureDir, "video");
  const first = (await readdir(dir).catch(() => [] as string[])).filter((n) => VIDEO.has(extname(n).toLowerCase())).sort()[0];
  return first === undefined ? fallback : formatForClip(await probeFile(join(dir, first)));
}
