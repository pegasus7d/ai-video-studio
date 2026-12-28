import type { YouTube } from "@shared/youtube/api.ts";

/** What YouTube counted for one video. Numbers only: what they mean is not said, and least of all in the first days. */
export interface Stats {
  readonly id: string; readonly title: string; readonly publishedAt: string;
  /** Now. */ readonly views: number; readonly likes: number; readonly comments: number;
  /** YouTube's own report, two to three days behind; nothing until it has one. */
  readonly watched?: { readonly hours: number; readonly averageS: number; readonly averagePercent: number };
}
export async function videoStats(yt: YouTube, id: string, today = new Date()): Promise<Stats> {
  if (!/^[\w-]{6,64}$/u.test(id)) throw new Error(`"${id}" is not a video's id`);
  const v = ((await yt.get("/youtube/v3/videos", { part: "snippet,statistics", id }))["items"] as Array<{ snippet: { title: string; publishedAt: string }; statistics: Record<string, string> }> | undefined)?.[0];
  if (v === undefined) throw new Error(`there is no video ${id}`);
  const metrics = "estimatedMinutesWatched,averageViewDuration,averageViewPercentage";
  const row = ((await yt.report({ ids: "channel==MINE", startDate: v.snippet.publishedAt.slice(0, 10), endDate: today.toISOString().slice(0, 10), metrics, filters: `video==${id}` }))["rows"] as number[][] | undefined)?.[0];
  const n = (k: string): number => Number(v.statistics[k] ?? 0);
  return { id, title: v.snippet.title, publishedAt: v.snippet.publishedAt, views: n("viewCount"), likes: n("likeCount"), comments: n("commentCount"),
    ...(row === undefined || row.length < 3 ? {} : { watched: { hours: row[0]! / 60, averageS: row[1]!, averagePercent: row[2]! } }) };
}
const minutes = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
export const sayStats = (s: Stats): string => [s.title, `  views      ${s.views}`, `  likes      ${s.likes}`, `  comments   ${s.comments}`,
  ...(s.watched === undefined ? ["  watch time YouTube has no report yet (it is 2 to 3 days behind)"]
    : [`  watch time ${s.watched.hours.toFixed(1)} hours (2 to 3 days behind)`, `  average    ${minutes(s.watched.averageS)}, ${s.watched.averagePercent.toFixed(0)}% of the video`]),
  "  click-through rate: only in Studio (Analytics > Reach)"].join("\n");
