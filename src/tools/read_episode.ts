import { z } from "zod";
import { createDb } from "@core/db/client.ts";
import { defineTool, MANIFEST } from "@core/tool.ts";
import { EpisodeShot, loadEpisode } from "@shared/episode.ts";
import { EPISODE_PROFILE, scenesOf } from "@shared/episode-make.ts";

/** An episode's plan and what is made of it, as a director needs it to change one (ADR 0056). */
export default defineTool({
  meta: {
    name: "read_episode", mutates: false, costs: "ms",
    // ponytail: not offered to the local brain until a pack and an eval ask for it.
    local: false,
    summary: "An episode's scenes with their shots, lines and feelings, what is wrong with each, and which are made.",
  },
  input: z.strictObject({ episode: z.string().min(1).describe("The episode's id, e.g. episode-2.") }),
  output: z.strictObject({
    title: z.string(), series: z.string(),
    scenes: z.array(z.strictObject({ n: z.number(), name: z.string(), part: z.string(), place: z.string(), mood: z.string(), state: z.string(), problems: z.array(z.string()), shots: z.array(EpisodeShot) })),
  }),
  run: async ({ episode }, ctx) => {
    const places = ctx.episodesDir === undefined ? {} : { root: ctx.episodesDir };
    const e = loadEpisode(episode, places.root);
    const states = new Map(scenesOf(createDb(ctx.dbPath ?? MANIFEST), e, EPISODE_PROFILE, places).map((s) => [s.n, s]));
    return {
      title: e.title, series: e.series,
      scenes: e.scenes.map((s) => ({ n: s.n, name: s.name, part: s.part, place: s.place, mood: s.mood, state: states.get(s.n)!.state, problems: states.get(s.n)!.problems.map((p) => p.what), shots: s.shots })),
    };
  },
});
