import type { Write, YouTube } from "@shared/youtube/api.ts";

/** A made-up channel in memory, for trying everything without YouTube: `--mock`, or `AVS_YOUTUBE=mock`. Nothing leaves the Mac. */
interface V { id: string; title: string; views: number; seconds: number; size: [number, number] | undefined; status: Record<string, unknown>; at: string }
interface P { id: string; title: string; description: string; privacy: string; items: Array<{ id: string; video: string }> }
type Body = { id?: string; snippet?: { title?: string; description?: string; playlistId?: string; resourceId?: { videoId: string }; position?: number }; status?: Record<string, unknown> };

export function mockChannel(): YouTube & { readonly videos: V[]; readonly lists: P[]; readonly sent: Write[] } {
  const status = (privacyStatus: string) => ({ privacyStatus, embeddable: true, publicStatsViewable: false, license: "youtube", selfDeclaredMadeForKids: false });
  const videos: V[] = [
    { id: "mockEpisode1", title: "Episode 1", views: 412, seconds: 530, size: [1920, 1080], status: status("public"), at: "2026-12-28T09:30:00Z" },
    ...Array.from({ length: 12 }, (_, i): V => ({ id: `mockShort${String(i + 1).padStart(2, "0")}`, title: `Short ${i + 1}`, views: ((i * 7919) % 13) * 730 + 40, seconds: 20 + i, size: [1080, 1920], status: status("public"), at: `2026-0${1 + (i % 9)}-11T10:00:00Z` })),
    { id: "mockUnsure01", title: "An old upload with no size", views: 15, seconds: 25, size: undefined, status: status("public"), at: "2024-03-01T10:00:00Z" },
    { id: "mockHidden01", title: "A private Short", views: 2, seconds: 25, size: [1080, 1920], status: status("private"), at: "2025-03-01T10:00:00Z" },
  ];
  const lists: P[] = [
    { id: "PLmockEpisodes", title: "विक्रम और बेताल | Vikram aur Betaal", description: "In order", privacy: "public", items: [{ id: "item1", video: "mockEpisode1" }] },
    { id: "PLmockOld", title: "Old Shorts", description: "", privacy: "private", items: ["mockShort01", "mockShort02", "mockShort03"].map((video, i) => ({ id: `old${i}`, video })) },
  ];
  const sent: Write[] = [];
  let made = 0;
  const named = (id: string): string => videos.find((v) => v.id === id)?.title ?? id;
  const list = (id: string | undefined): P => { const p = lists.find((x) => x.id === id); if (p === undefined) throw new Error(`mock: no playlist ${id}`); return p; };
  return {
    signedIn: true, videos, lists, sent,
    get: (path, q) => {
      const items = path.endsWith("/channels") ? [{ contentDetails: { relatedPlaylists: { uploads: "UUmock" } } }]
        : path.endsWith("/playlists") ? lists.map((p) => ({ id: p.id, snippet: { title: p.title, description: p.description }, status: { privacyStatus: p.privacy }, contentDetails: { itemCount: p.items.length } }))
        : path.endsWith("/playlistItems") ? (q["playlistId"] === "UUmock" ? videos.map((v) => ({ id: v.id, video: v.id })) : list(q["playlistId"]).items).map((i) => ({ id: i.id, contentDetails: { videoId: i.video }, snippet: { title: named(i.video), resourceId: { videoId: i.video } } }))
        : videos.filter((v) => (q["id"] ?? "").split(",").includes(v.id)).map((v) => ({ id: v.id, snippet: { title: v.title, publishedAt: v.at }, status: v.status, statistics: { viewCount: String(v.views), likeCount: String(Math.round(v.views / 20)), commentCount: String(Math.round(v.views / 90)) },
          contentDetails: { duration: `PT${Math.floor(v.seconds / 60)}M${v.seconds % 60}S` }, ...(v.size === undefined ? {} : { fileDetails: { videoStreams: [{ widthPixels: v.size[0], heightPixels: v.size[1] }] } }) }));
      return Promise.resolve({ items });
    },
    report: (q) => {
      const v = videos.find((x) => q["filters"] === `video==${x.id}`);
      return Promise.resolve(v === undefined || v.views < 100 ? {} : { rows: [[v.views * 3, 187, 35.3]] });
    },
    send: (w) => {
      sent.push(w);
      const b = (w.body ?? {}) as Body, id = `mockNew${++made}`;
      if (w.upload === true) videos.push({ id, title: b.snippet?.title ?? "", views: 0, seconds: 40, size: [1080, 1920], status: b.status ?? {}, at: new Date().toISOString() });
      else if (w.path.endsWith("/videos")) { const v = videos.find((x) => x.id === b.id); if (v !== undefined) v.status = { ...status("private"), embeddable: false, ...b.status }; }
      else if (w.path.endsWith("/playlists")) {
        const p = { title: b.snippet?.title ?? "", description: b.snippet?.description ?? "", privacy: String(b.status?.["privacyStatus"] ?? "private") };
        if (w.method === "POST") lists.push({ id: `PL${id}`, ...p, items: [] }); else Object.assign(list(b.id), p);
        return Promise.resolve({ id: `PL${id}` });
      } else if (w.path.endsWith("/playlistItems")) {
        if (w.method === "DELETE") for (const p of lists) p.items = p.items.filter((i) => i.id !== w.query["id"]);
        else if (w.method === "POST") list(b.snippet?.playlistId).items.push({ id, video: b.snippet?.resourceId?.videoId ?? "" });
        else { const p = list(b.snippet?.playlistId), at = p.items.findIndex((i) => i.id === b.id); p.items.splice(b.snippet?.position ?? 0, 0, ...p.items.splice(at, 1)); }
      }
      return Promise.resolve({ id });
    },
  };
}
