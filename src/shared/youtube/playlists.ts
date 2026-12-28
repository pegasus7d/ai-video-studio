import { z } from "zod";
import { all, type YouTube } from "@shared/youtube/api.ts";

/** The channel's playlists, and the five things done to one (ADR 0057). The page and `avs youtube playlists` send the same op. */
const id = z.string().regex(/^[\w-]{6,64}$/u, "that is not a video's id"), list = z.string().trim().min(1).max(150);
const Privacy = z.enum(["public", "unlisted", "private"]);
export const PlaylistOp = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("create"), title: list.regex(/^[^<>]*$/u, "YouTube refuses < and >"), description: z.string().max(5000).default(""), privacy: Privacy.default("private") }),
  z.strictObject({ op: z.literal("add"), playlist: list, videos: z.array(id).min(1).max(50) }),
  z.strictObject({ op: z.literal("remove"), playlist: list, videos: z.array(id).min(1).max(50) }),
  z.strictObject({ op: z.literal("visibility"), playlist: list, privacy: Privacy }),
  /** The videos named come first, in this order; the others follow as they are. */
  z.strictObject({ op: z.literal("order"), playlist: list, videos: z.array(id).min(1).max(200) }),
]);
export type PlaylistOp = z.infer<typeof PlaylistOp>;

interface Raw { id: string; snippet: { title: string; description?: string; defaultLanguage?: string }; status: { privacyStatus: string }; contentDetails?: { itemCount?: number }; localizations?: unknown }
interface Item { id: string; snippet: { title: string; resourceId: { videoId: string } } }
export interface Playlist { readonly id: string; readonly title: string; readonly privacy: string; readonly count: number }

const mine = async (yt: YouTube): Promise<Raw[]> => await all(yt, "/youtube/v3/playlists", { part: "snippet,status,contentDetails,localizations", mine: "true" }) as unknown as Raw[];
export const playlists = async (yt: YouTube): Promise<Playlist[]> => (await mine(yt)).map((p) => ({ id: p.id, title: p.snippet.title, privacy: p.status.privacyStatus, count: p.contentDetails?.itemCount ?? 0 }));
const items = async (yt: YouTube, playlistId: string): Promise<Item[]> => await all(yt, "/youtube/v3/playlistItems", { part: "snippet", playlistId }) as unknown as Item[];
export const playlistVideos = async (yt: YouTube, playlistId: string): Promise<Array<{ id: string; title: string }>> => (await items(yt, playlistId)).map((i) => ({ id: i.snippet.resourceId.videoId, title: i.snippet.title }));

/** By its id or its whole name; two of one name are never guessed between. */
async function find(yt: YouTube, name: string): Promise<Raw> {
  const lists = await mine(yt), found = lists.filter((p) => p.id === name || p.snippet.title.toLowerCase() === name.toLowerCase());
  if (found.length === 1) return found[0]!;
  throw new Error(found.length > 1 ? `there are ${found.length} playlists called "${name}": give the id (${found.map((p) => p.id).join(", ")})` : `there is no playlist "${name}"; there is ${lists.map((p) => `"${p.snippet.title}"`).join(", ") || "none"}`);
}

export const addWrite = (playlistId: string, name: string, videoId: string) => ({
  method: "POST" as const, path: "/youtube/v3/playlistItems", query: { part: "snippet" }, says: `add ${videoId} to "${name}"`,
  body: { snippet: { playlistId, resourceId: { kind: "youtube#video", videoId } } },
});
export const createWrite = (o: { title: string; description?: string; privacy?: string }) => ({
  method: "POST" as const, path: "/youtube/v3/playlists", query: { part: "snippet,status" }, says: `make the playlist "${o.title}", ${o.privacy ?? "private"}`,
  body: { snippet: { title: o.title, description: o.description ?? "" }, status: { privacyStatus: o.privacy ?? "private" } },
});

export async function changePlaylist(yt: YouTube, op: PlaylistOp): Promise<string> {
  if (op.op === "create") { await yt.send(createWrite(op)); return `made "${op.title}" (${op.privacy})`; }
  const p = await find(yt, op.playlist), name = p.snippet.title;
  if (op.op === "visibility") {
    if (p.status.privacyStatus === op.privacy) return `"${name}" is ${op.privacy} already`;
    // The name and the rest are sent back as they are: what is left out is wiped.
    await yt.send({ method: "PUT", path: "/youtube/v3/playlists", query: { part: `snippet,status${p.localizations === undefined ? "" : ",localizations"}` }, says: `set "${name}" to ${op.privacy}`,
      body: { id: p.id, snippet: { title: name, description: p.snippet.description ?? "", ...(p.snippet.defaultLanguage === undefined ? {} : { defaultLanguage: p.snippet.defaultLanguage }) }, status: { privacyStatus: op.privacy }, ...(p.localizations === undefined ? {} : { localizations: p.localizations }) } });
    return `"${name}" is ${op.privacy}`;
  }
  const inside = await items(yt, p.id), has = (v: string): Item | undefined => inside.find((i) => i.snippet.resourceId.videoId === v);
  if (op.op === "add") {
    const fresh = [...new Set(op.videos)].filter((v) => has(v) === undefined);
    for (const v of fresh) await yt.send(addWrite(p.id, name, v));
    return `${fresh.length} added to "${name}"${fresh.length === op.videos.length ? "" : `; ${op.videos.length - fresh.length} there already`}`;
  }
  const lost = op.videos.filter((v) => has(v) === undefined);
  if (lost.length > 0) throw new Error(`not in "${name}": ${lost.join(", ")}. Nothing was changed`);
  if (op.op === "remove") {
    const out = inside.filter((i) => op.videos.includes(i.snippet.resourceId.videoId));
    for (const i of out) await yt.send({ method: "DELETE", path: "/youtube/v3/playlistItems", query: { id: i.id }, says: `take "${i.snippet.title}" (${i.snippet.resourceId.videoId}) out of "${name}"; the video itself stays` });
    return `${out.length} taken out of "${name}"`;
  }
  const now = [...inside];
  let moved = 0;
  for (const [position, v] of [...new Set(op.videos)].entries()) {
    const at = now.findIndex((i) => i.snippet.resourceId.videoId === v), item = now[at]!;
    if (at === position) continue;
    await yt.send({ method: "PUT", path: "/youtube/v3/playlistItems", query: { part: "snippet" }, says: `put "${item.snippet.title}" (${v}) at place ${position + 1} of "${name}"`,
      body: { id: item.id, snippet: { playlistId: p.id, resourceId: { kind: "youtube#video", videoId: v }, position } } });
    now.splice(position, 0, ...now.splice(at, 1));
    moved++;
  }
  return moved === 0 ? `"${name}" is in that order already` : `"${name}" is in order, ${moved} moved`;
}
