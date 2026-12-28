import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { type YouTube, YouTubeError } from "@shared/youtube/api.ts";
import { privacyWrite, type Video, videosById } from "@shared/youtube/videos.ts";

/**
 * Only the best Shorts stay on the channel's page (ADR 0057): the rest become Unlisted, which keeps their views and their
 * links. A list of what is about to change is written first, and undo reads it.
 */
export interface TidyPlan { readonly keep: ReadonlyArray<Video>; readonly go: ReadonlyArray<Video>; /** Public, and perhaps Shorts: left alone, and said. */ readonly unsure: ReadonlyArray<Video> }

export function planTidy(videos: ReadonlyArray<Video>, o: { keepTop: number; keep?: ReadonlyArray<string> }): TidyPlan {
  if (!Number.isInteger(o.keepTop) || o.keepTop < 1) throw new Error("say how many Shorts to keep, 1 or more");
  const named = new Set(o.keep ?? []), lost = [...named].filter((id) => !videos.some((v) => v.id === id));
  if (lost.length > 0) throw new Error(`not on this channel: ${lost.join(", ")}. Nothing was changed`);
  const open = videos.filter((v) => v.privacy === "public");
  const shorts = open.filter((v) => v.kind === "short").sort((a, b) => b.views - a.views || a.id.localeCompare(b.id));
  const stays = new Set([...shorts.slice(0, o.keepTop).map((v) => v.id), ...named]);
  return { keep: shorts.filter((v) => stays.has(v.id)), go: shorts.filter((v) => !stays.has(v.id)), unsure: open.filter((v) => v.kind === "unsure") };
}

const Saved = z.object({
  madeAt: z.string(), keep: z.array(z.string()),
  videos: z.array(z.object({ id: z.string(), title: z.string(), views: z.number() })),
});
export type Saved = z.infer<typeof Saved>;
export function readSaved(file: string): Saved {
  const read = existsSync(file) ? Saved.safeParse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  if (read?.success !== true) throw new Error(`${file} is not a list that tidy saved`);
  return read.data;
}
/** Where the lists go: beside the episodes, not in a folder that is cleaned. */
export const tidyDir = (c: { readonly episodes: string }): string => join(c.episodes, "tidy");
export const savedLists = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f)) : []);

/** The last look before a write: a kept video is never changed, whatever the plan says. */
export function guard(id: string, keep: ReadonlySet<string>): void {
  if (keep.has(id)) throw new Error(`stopped: ${id} is on the list to keep, and was about to be changed`);
}

export interface Changed { readonly done: ReadonlyArray<string>; readonly left: ReadonlyArray<string>; /** Why it stopped before the end. */ readonly stopped?: string }
async function setAll(yt: YouTube, videos: ReadonlyArray<Pick<Video, "id" | "title" | "status">>, to: Video["privacy"], keep: ReadonlySet<string>): Promise<Changed> {
  const done: string[] = [];
  for (const v of videos) {
    guard(v.id, keep);
    try { await yt.send(privacyWrite(v, to)); } catch (err) {
      if (!(err instanceof YouTubeError)) throw err;
      return { done, left: videos.slice(done.length).map((x) => x.id), stopped: err.message };
    }
    done.push(v.id);
  }
  return { done, left: [] };
}

/** `dir`: where the list is saved, before the first write; a dry run saves nothing. */
export async function applyTidy(yt: YouTube, plan: TidyPlan, o: { dir?: string; now?: Date } = {}): Promise<Changed & { readonly file?: string }> {
  const keep = new Set([...plan.keep, ...plan.unsure].map((v) => v.id));
  for (const v of plan.go) guard(v.id, keep);
  if (plan.go.length === 0 || o.dir === undefined) return await setAll(yt, plan.go, "unlisted", keep);
  const madeAt = (o.now ?? new Date()).toISOString(), file = join(o.dir, `${madeAt.replace(/[:.]/gu, "-")}.json`);
  mkdirSync(o.dir, { recursive: true });
  const saved: Saved = { madeAt, keep: [...keep], videos: plan.go.map(({ id, title, views }) => ({ id, title, views })) };
  writeFileSync(file, JSON.stringify(saved, null, 1), { flag: "wx" });
  return { ...await setAll(yt, plan.go, "unlisted", keep), file };
}

/** Public again: what the list names and is still Unlisted. What was made Private since is somebody's later decision. */
export async function undoTidy(yt: YouTube, saved: Saved): Promise<Changed & { readonly skipped: ReadonlyArray<string> }> {
  const now = await videosById(yt, saved.videos.map((v) => v.id)), back = now.filter((v) => v.privacy === "unlisted");
  const skipped = saved.videos.filter((v) => !back.some((b) => b.id === v.id)).map((v) => v.id);
  return { ...await setAll(yt, back, "public", new Set()), skipped };
}
