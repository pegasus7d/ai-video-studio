import { all, type YouTube } from "@shared/youtube/api.ts";

/** The channel's videos as the API gives them, and which of them are Shorts: the API does not say, so it is worked out. */
export interface Video {
  readonly id: string; readonly title: string; readonly privacy: "public" | "unlisted" | "private"; readonly views: number; readonly publishedAt: string;
  /** `unsure`: its length or its shape is not known. It is never changed. */
  readonly kind: "short" | "long" | "unsure";
  /** Its whole status: what is left out of an update, YouTube resets. */
  readonly status: Record<string, unknown>;
}
interface Raw {
  id: string; snippet?: { title?: string; publishedAt?: string }; status?: Record<string, unknown>; statistics?: { viewCount?: string }; contentDetails?: { duration?: string };
  fileDetails?: { videoStreams?: Array<{ widthPixels?: number; heightPixels?: number; rotation?: string }> };
}
/** A Short is up to three minutes, and square or upright. */
const SHORT_S = 180;
export function seconds(iso: string | undefined): number | undefined {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/u.exec(iso ?? "");
  return m === null ? undefined : Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}
function kindOf(v: Raw): Video["kind"] {
  const s = seconds(v.contentDetails?.duration), f = v.fileDetails?.videoStreams?.[0];
  if (s === undefined || s === 0) return "unsure";
  if (s > SHORT_S) return "long";
  if (f?.widthPixels === undefined || f.heightPixels === undefined) return "unsure";
  const turned = f.rotation === "clockwise" || f.rotation === "counterClockwise", [w, h] = turned ? [f.heightPixels, f.widthPixels] : [f.widthPixels, f.heightPixels];
  return w <= h ? "short" : "long";
}

export async function videosById(yt: YouTube, ids: ReadonlyArray<string>): Promise<Video[]> {
  const out: Video[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const got = await yt.get("/youtube/v3/videos", { part: "snippet,status,statistics,contentDetails,fileDetails", id: ids.slice(i, i + 50).join(","), maxResults: "50" });
    for (const v of (got["items"] ?? []) as Raw[]) {
      out.push({ id: v.id, title: v.snippet?.title ?? "", publishedAt: v.snippet?.publishedAt ?? "", privacy: (v.status?.["privacyStatus"] ?? "private") as Video["privacy"], views: Number(v.statistics?.viewCount ?? 0), kind: kindOf(v), status: v.status ?? {} });
    }
  }
  return out;
}

export async function channelVideos(yt: YouTube): Promise<Video[]> {
  const me = await yt.get("/youtube/v3/channels", { part: "contentDetails", mine: "true" });
  const uploads = (me["items"] as Array<{ contentDetails: { relatedPlaylists: { uploads: string } } }> | undefined)?.[0]?.contentDetails.relatedPlaylists.uploads;
  if (uploads === undefined) throw new Error("this Google account has no YouTube channel");
  const items = await all(yt, "/youtube/v3/playlistItems", { part: "contentDetails", playlistId: uploads });
  return await videosById(yt, [...new Set(items.map((i) => (i["contentDetails"] as { videoId: string }).videoId))]);
}

/** The fields of a status that can be written. The ones an update leaves out go back to YouTube's defaults, so all are sent. */
const WRITABLE = ["embeddable", "publicStatsViewable", "license", "publishAt", "selfDeclaredMadeForKids", "containsSyntheticMedia"];
export const privacyWrite = (v: { id: string; title: string; status: Record<string, unknown> }, to: Video["privacy"]) => ({
  method: "PUT" as const, path: "/youtube/v3/videos", query: { part: "status" }, says: `set "${v.title}" (${v.id}) to ${to[0]!.toUpperCase()}${to.slice(1)}`,
  body: { id: v.id, status: { ...Object.fromEntries(Object.entries(v.status).filter(([k]) => WRITABLE.includes(k))), privacyStatus: to } },
});
