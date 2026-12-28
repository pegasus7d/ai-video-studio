import { Hono } from "hono";
import { z } from "zod";
import { ownPageOnly } from "@api/channel-guard.ts";
import { loadChannel } from "@shared/channel/channel.ts";
import { finishedEpisodes, openEpisode } from "@shared/channel/episode-folder.ts";
import { loadShorts } from "@shared/shorts/shorts-file.ts";
import type { Write } from "@shared/youtube/api.ts";
import { BY_HAND } from "@shared/youtube/by-hand.ts";
import { type Door, openDoor, run } from "@shared/youtube/door.ts";
import { changePlaylist, PlaylistOp, playlists, playlistVideos } from "@shared/youtube/playlists.ts";
import { linkOf, packOf, publish, published, WHAT, type What } from "@shared/youtube/publish.ts";
import { videoStats } from "@shared/youtube/stats.ts";
import { applyTidy, planTidy, readSaved, savedLists, tidyDir, undoTidy } from "@shared/youtube/tidy.ts";
import { channelVideos } from "@shared/youtube/videos.ts";

export interface YouTubeOptions { readonly channel?: string; readonly door?: () => Door }
const Upload = z.strictObject({ episode: z.string(), what: z.enum(WHAT), public: z.boolean().default(false), altered: z.boolean().optional(), confirmed: z.boolean().default(false) });
const Tidy = z.strictObject({ keepTop: z.number().int().min(1).max(500), keep: z.array(z.string()).max(500).default([]), /** The Shorts somebody saw on the list of what goes, and agreed to. */ go: z.array(z.string()).optional(), confirmed: z.boolean().default(false) });
const Change = z.strictObject({ change: PlaylistOp, confirmed: z.boolean().default(false) });
const said = (writes: ReadonlyArray<Write>): string[] => writes.map((w) => w.says);

/** The Channel page's half of the API (ADR 0057). Every change answers with what it would do, until it is sent `confirmed`. */
export function youtube(o: YouTubeOptions = {}): Hono {
  const app = new Hono(), door = o.door ?? (() => openDoor());
  let upload: { what: string; state: "going" | "done" | "failed"; says: ReadonlyArray<string> } | undefined;
  const parse = async <T>(schema: z.ZodType<T>, c: { req: { json: () => Promise<unknown> } }): Promise<T> => {
    const read = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!read.success) throw new Error(read.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    return read.data;
  };
  const signed = (d: Door): Door => { if (!d.yt.signedIn) throw new Error("Nobody is signed in. In a terminal: avs youtube signin"); return d; };

  app.use("/youtube/*", ownPageOnly);
  app.use("/youtube", ownPageOnly);
  app.onError((err, c) => c.json({ error: err.message }, 400));

  app.get("/youtube", (c) => {
    const channel = loadChannel(o.channel);
    const packs = finishedEpisodes(channel.episodes).flatMap((id) => {
      const e = openEpisode(id, channel.episodes), up = published(e), planned = loadShorts(e)?.shorts.map((s) => s.id) ?? [];
      return WHAT.filter((w) => w === "episode" || planned.includes(w)).map((what) => {
        const sent = up[what], url = sent === undefined ? {} : { url: linkOf(sent.videoId), missing: (["playlist", ...(what === "episode" && e.thumbnail !== undefined ? ["thumbnail"] : [])] as const).some((s) => !(sent.done as string[]).includes(s)) };
        try { const p = packOf(e, what, channel); return { episode: id, ...p, file: undefined, thumbnail: p.thumbnail !== undefined, ...url }; }
        catch (err) { return { episode: id, what, title: "", description: "", tags: [], playlist: "", thumbnail: false, problems: [err instanceof Error ? err.message : String(err)], notes: [], ...url }; }
      });
    });
    return c.json({ channel: channel.name, mode: door().mode, packs, byHand: BY_HAND, ...(upload === undefined ? {} : { upload }) });
  });
  app.get("/youtube/thumbnail/:id", (c) => {
    const e = openEpisode(c.req.param("id"), loadChannel(o.channel).episodes);
    return e.thumbnail === undefined ? c.json({ error: "There is no thumbnail." }, 404) : new Response(Bun.file(e.thumbnail));
  });

  app.post("/youtube/upload", async (c) => {
    const ask = await parse(Upload, c), channel = loadChannel(o.channel), e = openEpisode(ask.episode, channel.episodes), pack = packOf(e, ask.what as What, channel), d = door();
    const go = (confirmed: boolean) => run(d, confirmed, (yt, dry) => publish(yt, e, pack, channel, { dry, public: ask.public, ...(ask.altered === undefined ? {} : { altered: ask.altered }) }));
    if (!ask.confirmed || !d.yt.signedIn) { const r = await go(false); return c.json({ would: said(r.writes), says: r.out.says }); }
    if (upload?.state === "going") return c.json({ error: "Something is going up already." }, 409);
    // Half a gigabyte takes minutes: the page asks how it stands.
    const what = `${ask.episode}, ${ask.what}`;
    upload = { what, state: "going", says: [] };
    void go(true).then((r) => { upload = { what, state: "done", says: r.out.says }; }, (err: unknown) => { upload = { what, state: "failed", says: [err instanceof Error ? err.message : String(err)] }; });
    return c.json({ started: true }, 202);
  });

  app.get("/youtube/playlists", async (c) => c.json({ playlists: await playlists(signed(door()).yt) }));
  app.get("/youtube/playlists/:id", async (c) => c.json({ videos: await playlistVideos(signed(door()).yt, c.req.param("id")) }));
  app.post("/youtube/playlists", async (c) => {
    const ask = await parse(Change, c), d = door();
    if (ask.change.op !== "create") signed(d);
    const r = await run(d, ask.confirmed, (yt) => changePlaylist(yt, ask.change));
    return c.json(r.dry ? { would: said(r.writes), says: [r.out] } : { says: [r.out] });
  });

  app.post("/youtube/tidy", async (c) => {
    const ask = await parse(Tidy, c), channel = loadChannel(o.channel), d = signed(door());
    const plan = planTidy(await channelVideos(d.yt), ask), brief = (v: { id: string; title: string; views: number }) => ({ id: v.id, title: v.title, views: v.views });
    if (!ask.confirmed) return c.json({ keep: plan.keep.map(brief), go: plan.go.map(brief), unsure: plan.unsure.map(brief) });
    if (ask.go === undefined) throw new Error("send the list that was agreed to");
    // Views move between the look and the yes: only what was on the list that was seen is changed.
    const agreed = new Set(ask.go), r = await run(d, true, (yt) => applyTidy(yt, { ...plan, go: plan.go.filter((v) => agreed.has(v.id)) }, { dir: tidyDir(channel) }));
    return c.json({ says: [`${r.out.done.length} Shorts are Unlisted now.`, ...(r.out.stopped === undefined ? [] : [`${r.out.left.length} are left: ${r.out.stopped}`])] });
  });
  app.get("/youtube/tidy", (c) => {
    const last = savedLists(tidyDir(loadChannel(o.channel))).at(-1);
    return c.json(last === undefined ? {} : { last: { at: readSaved(last).madeAt, count: readSaved(last).videos.length } });
  });
  app.post("/youtube/tidy/undo", async (c) => {
    const ask = await parse(z.strictObject({ confirmed: z.boolean().default(false) }), c), d = signed(door()), file = savedLists(tidyDir(loadChannel(o.channel))).at(-1);
    if (file === undefined) throw new Error("nothing was tidied yet");
    const r = await run(d, ask.confirmed, (yt) => undoTidy(yt, readSaved(file)));
    return c.json(r.dry ? { would: said(r.writes), says: [] } : { says: [`${r.out.done.length} Shorts are Public again.`, ...(r.out.stopped === undefined ? [] : [`${r.out.left.length} are left: ${r.out.stopped}`])] });
  });

  app.get("/youtube/stats/:id", async (c) => c.json(await videoStats(signed(door()).yt, c.req.param("id"))));
  return app;
}
