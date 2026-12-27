import { existsSync } from "node:fs";
import { Hono } from "hono";
import * as live from "@api/live.ts";
import { samplePath, voiceSample } from "@api/voice-sample.ts";
import { castOf, castProblem, seriesIds, setCast } from "@shared/cast.ts";
import { loadSeries } from "@shared/series.ts";
import { voiceNamed, VOICES } from "@shared/voice-list.ts";

/** The cast panel's half of the API (ADR 0051): who speaks as whom, changed by the same `setCast` as the chat and `avs cast`. */
export interface CastOptions { readonly root?: string; readonly samples?: string; /** A film is being made: the Mac has no memory for a voice as well. */ readonly busy?: () => boolean }

export function cast(o: CastOptions = {}): Hono {
  const app = new Hono();
  const busy = o.busy ?? (() => live.list().some((r) => r.status === "running"));
  const view = () => ({
    series: seriesIds(o.root).map((id) => {
      const series = loadSeries(id, o.root);
      const [en, hi] = (["en", "hi"] as const).map((l) => castProblem(series, Object.keys(series.characters), l));
      return { id, rows: castOf(series), problems: { ...(en === undefined ? {} : { en }), ...(hi === undefined ? {} : { hi }) } };
    }),
    voices: VOICES.map(({ id, name, says, language }) => ({ id, name, says, language })),
  });

  app.get("/cast", (c) => c.json(view()));

  app.get("/cast/sample", async (c) => {
    const [voice, style] = [voiceNamed(c.req.query("voice") ?? ""), c.req.query("style") ?? ""];
    if (voice === undefined) return c.json({ error: "There is no such voice." }, 400);
    if (!existsSync(samplePath(voice, style, o.samples)) && busy()) return c.json({ error: "A film is being made. Play this once it is done." }, 409);
    try {
      return new Response(Bun.file(await voiceSample(voice, style, o.samples)), { headers: { "content-type": "audio/wav" } });
    } catch (err) {
      return c.json({ error: `I could not make a sample: ${err instanceof Error ? err.message : String(err)}` }, 500);
    }
  });

  app.post("/cast/:series", async (c) => {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const text = (key: string) => (typeof body[key] === "string" ? body[key].slice(0, 200) : undefined);
    const done = setCast(c.req.param("series"), { who: text("who") ?? "", voice: text("voice"), style: text("style") }, o.root);
    return done.ok ? c.json({ ...view(), says: done.says }) : c.json({ error: done.says }, 400);
  });
  return app;
}
