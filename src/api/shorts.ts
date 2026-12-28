import { existsSync } from "node:fs";
import { Hono } from "hono";
import { ownPageOnly } from "@api/channel-guard.ts";
import * as live from "@api/live.ts";
import { loadChannel } from "@shared/channel/channel.ts";
import { type EpisodeFolder, finishedEpisodes, openEpisode } from "@shared/channel/episode-folder.ts";
import type { FindFaces } from "@shared/shorts/faces.ts";
import { madeOf, makeShort } from "@shared/shorts/make-short.ts";
import type { Heard } from "@shared/shorts/moments.ts";
import { proposeShorts } from "@shared/shorts/propose.ts";
import { changeShort, lengthOf, loadShorts, SHORT_IDS, ShortEdit, shortFile, shortWords } from "@shared/shorts/shorts-file.ts";
import { linkOf, published } from "@shared/youtube/publish.ts";
import { probeFile } from "@shared/video-probe.ts";

export interface ShortsOptions { readonly channel?: string; readonly hear?: () => Promise<Heard[]>; readonly find?: FindFaces; /** A film is being made: there is no memory for Whisper as well. */ readonly busy?: () => boolean }
interface Job { readonly doing: string; readonly error?: string }

/** The Shorts page's half of the API (ADR 0057), on the code `avs shorts` uses. */
export function shorts(o: ShortsOptions = {}): Hono {
  const app = new Hono(), jobs = new Map<string, Job>();
  const busy = o.busy ?? (() => live.list().some((r) => r.status === "running"));
  const open = (id: string): EpisodeFolder => openEpisode(id, loadChannel(o.channel).episodes);
  const working = (id: string): boolean => { const j = jobs.get(id); return j !== undefined && j.error === undefined; };
  /** One piece of work an episode; the page asks how it stands. */
  const start = (id: string, doing: string, work: (say: (line: string) => void) => Promise<unknown>): void => {
    jobs.set(id, { doing });
    void work((line) => { jobs.set(id, { doing: line }); }).then(() => { jobs.delete(id); }, (err: unknown) => { jobs.set(id, { doing, error: err instanceof Error ? err.message : String(err) }); });
  };
  const view = (e: EpisodeFolder) => {
    const file = loadShorts(e), up = published(e), job = jobs.get(e.id);
    return {
      id: e.id, title: e.text.title, ...(file?.link === undefined ? {} : { link: file.link }), ...(job === undefined ? {} : { job }),
      shorts: (file?.shorts ?? []).map((s) => { const made = madeOf(e, s.id), sent = up[s.id]; return { ...s, seconds: lengthOf(s), words: shortWords(e, s, file?.link), ...(made === undefined ? {} : { made }), ...(sent === undefined ? {} : { url: linkOf(sent.videoId) }) }; }),
    };
  };

  app.use("/episodes-made/*", ownPageOnly);
  app.onError((err, c) => c.json({ error: err.message }, 400));
  app.get("/episodes-made", (c) => c.json({ episodes: finishedEpisodes(loadChannel(o.channel).episodes).map((id) => ({ id, title: open(id).text.title })) }));
  app.get("/episodes-made/:id/shorts", (c) => c.json(view(open(c.req.param("id")))));
  /** The video or the sheet of one Short, by its name: never a path. */
  app.get("/episodes-made/:id/shorts/:short/:file", (c) => {
    const e = open(c.req.param("id")), id = SHORT_IDS.find((s) => s === c.req.param("short")), kind = c.req.param("file");
    if (id === undefined || !["video", "sheet"].includes(kind)) return c.json({ error: "There is no such Short." }, 404);
    const path = kind === "video" ? shortFile(e, id) : shortFile(e, id).replace(/\.mp4$/u, ".contact.jpg");
    return existsSync(path) ? new Response(Bun.file(path)) : c.json({ error: "It is not made yet." }, 404);
  });

  app.post("/episodes-made/:id/shorts/plan", async (c) => {
    const e = open(c.req.param("id")), body = await c.req.json().catch(() => ({})) as { again?: unknown };
    if (working(e.id)) return c.json({ error: "It is being worked on already." }, 409);
    if (busy()) return c.json({ error: "A film is being made. Plan the Shorts once it is done." }, 409);
    start(e.id, "choosing the moments", (say) => proposeShorts(e, loadChannel(o.channel), { again: body.again === true, say, ...(o.hear === undefined ? {} : { hear: o.hear }) }));
    return c.json(view(e), 202);
  });
  app.post("/episodes-made/:id/shorts/make", async (c) => {
    const e = open(c.req.param("id")), body = await c.req.json().catch(() => ({})) as { short?: unknown }, file = loadShorts(e);
    const chosen = (file?.shorts ?? []).filter((s) => body.short === undefined || s.id === body.short);
    if (chosen.length === 0) return c.json({ error: "Plan the Shorts first." }, 400);
    if (working(e.id)) return c.json({ error: "It is being worked on already." }, 409);
    if (busy()) return c.json({ error: "A film is being made. Make the Shorts once it is done." }, 409);
    start(e.id, "starting", async (say) => { for (const s of chosen) await makeShort(e, s, loadChannel(o.channel), { say, ...(o.find === undefined ? {} : { find: o.find }) }); });
    return c.json(view(e), 202);
  });
  app.post("/episodes-made/:id/shorts/:short", async (c) => {
    const e = open(c.req.param("id")), body = ShortEdit.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: body.error.issues.map((i) => i.message).join("; ") }, 400);
    if (working(e.id)) return c.json({ error: "It is being made. Change it once it is done." }, 409);
    const done = changeShort(e, c.req.param("short"), body.data, (await probeFile(e.film)).durationMs / 1000);
    return done.ok ? c.json(view(e)) : c.json({ error: done.says }, 400);
  });
  return app;
}
