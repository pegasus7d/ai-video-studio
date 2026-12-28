import { Hono } from "hono";
import { type EpisodeOptions, episodeView, makeScene, startJoin, type Act } from "@api/episode-act.ts";
import { episodeIds, loadEpisode, picturesOf } from "@shared/episode.ts";
import { changeEpisode } from "@shared/episode-ops.ts";
import { EMOTIONS } from "@shared/feeling.ts";
import { VOICES } from "@shared/voice-list.ts";

/** The episode panel's half of the API (ADR 0056). A change goes through `changeEpisode`, as the chat's and `avs episode edit`'s do. */
export function episodes(o: EpisodeOptions = {}): Hono {
  const app = new Hono();
  const known = (id: string): boolean => episodeIds(o.root).includes(id);
  const gone = { error: "There is no such episode." };
  const body = async (c: { req: { json: () => Promise<unknown> } }) => await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const answer = (a: Act): [Record<string, unknown>, 200 | 202 | 400 | 409] =>
    "ask" in a ? [{ ask: a.ask }, 200] : a.ok ? [{ says: a.says, ...(a.runId === undefined ? {} : { runId: a.runId }) }, 202] : [{ error: a.says }, a.status];

  app.onError((err, c) => c.json({ error: err.message }, 400));
  app.get("/episodes", (c) => c.json({ episodes: episodeIds(o.root).map((id) => ({ id, title: loadEpisode(id, o.root).title })) }));
  app.use("/episodes/:id/*", async (c, next) => (known(c.req.param("id")) ? await next() : c.json(gone, 404)));

  app.get("/episodes/:id", async (c) => {
    const id = c.req.param("id");
    if (!known(id)) return c.json(gone, 404);
    const spoken = loadEpisode(id, o.root).language;
    return c.json({ ...await episodeView(id, o), emotions: EMOTIONS, voices: VOICES.filter((v) => v.language === spoken).map((v) => ({ id: v.id, name: v.name, says: v.says })) });
  });
  /** By name, looked up among the episode's own: never a path. */
  app.get("/episodes/:id/pictures/:name", (c) => {
    const all = picturesOf(loadEpisode(c.req.param("id"), o.root), o.root, o.seriesRoot), name = c.req.param("name");
    return Object.hasOwn(all, name) ? new Response(Bun.file(all[name]!)) : c.json({ error: "There is no such picture." }, 404);
  });
  app.post("/episodes/:id/ops", async (c) => {
    const id = c.req.param("id"), done = changeEpisode(id, (await body(c))["ops"], o.root);
    return done.ok ? c.json({ ...await episodeView(id, o), described: done.described }) : c.json({ error: done.message }, 400);
  });
  app.post("/episodes/:id/scenes/:n/make", async (c) => c.json(...answer(await makeScene(c.req.param("id"), Number(c.req.param("n")), { ...o, confirmed: (await body(c))["confirmed"] === true }))));
  app.post("/episodes/:id/join", async (c) => c.json(...answer(await startJoin(c.req.param("id"), { ...o, anyway: (await body(c))["anyway"] === true }))));
  return app;
}
